import { createHash, randomUUID } from 'node:crypto'

import { parseMarkdown, toMarkdown } from '@artefacts/page-format/markdown'
import { Inject, Injectable, Logger } from '@nestjs/common'
import { z } from 'zod'

import { addressName } from '../addresses/addresses.schemas.js'
import { artboardHashes, parseDesign, sha256Of, split } from '../artefacts/designs.js'
import { FilesRepository } from '../artefacts/files.repository.js'
import { normalised, searchableText } from '../artefacts/kinds.js'
import type { Person, Reader } from '../auth/actor.js'
import { eachOf } from '../common/each-of.js'
import { conflict, notFound, Problem, unavailable } from '../common/problem.js'
import { CONFIG, type Config } from '../config/config.js'
import { ConnectionsRepository } from '../connections/connections.repository.js'
import {
  GROUP_LAYER,
  IMPORT_FILES_AT_ONCE,
  IMPORT_PROGRESS_STEP,
  MYCELIUM_CLIENT_ID,
  MYCELIUM_NETWORK,
} from '../constants.js'
import { EventsService } from '../events/events.service.js'
import { documentOf, LivePages } from '../pages/live-pages.js'
import {
  type ArtefactToSave,
  type Grant,
  type ImportedItem,
  ImportsRepository,
} from './imports.repository.js'
import type {
  ExportedAccess,
  ExportedArtefact,
  ExportedAuthor,
  ExportedCollection,
  ExportedPage,
  ImportProblem,
  ImportStatus,
  KindProgress,
  MyceliumExport,
} from './imports.schemas.js'
import { MyceliumGroups } from './mycelium-groups.service.js'
import { type DeviceCode, MyceliumRepository } from './mycelium.repository.js'

type Content = Pick<ArtefactToSave, 'versions' | 'artboards' | 'text'>
type Plan = 'add' | 'update' | 'keep'
type Run = {
  person: Person
  state: ImportStatus['state']
  signInUrl: string | null
  token: string | undefined
  found: MyceliumExport | undefined
  contents: Map<string, Content>
  problems: Map<string, ImportProblem>
  handled: Set<string>
  progress: ImportStatus['progress']
  error: string | null
  isStopped: boolean
  isReadOnly: boolean
  afterFailure: 'ready' | 'signed_out'
  finished: Promise<void>
}
type Places = { groups: Map<string, string>; chats: Map<string, string>; ids: Map<string, string> }

class CannotImport extends Error {}

const FORGOTTEN: ImportStatus = {
  state: 'signed_out',
  signInUrl: null,
  counts: null,
  kinds: null,
  problems: [],
  progress: null,
  error: null,
}

const hashOf = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const authorOf = ({ kind, name }: ExportedAuthor) => ({ authorKind: kind, authorName: name })
const localIdFor = (sourceId: string) => (z.uuid().safeParse(sourceId).success ? sourceId : randomUUID())
const wait = (seconds: number) => new Promise((resolve) => setTimeout(resolve, seconds * 1000))

function parentsFirst(pages: ExportedPage[]): ExportedPage[] {
  const ids = new Set(pages.map((page) => page.id))
  const inside = (parentId: string | null): ExportedPage[] =>
    pages
      .filter((page) => (page.parent_id && ids.has(page.parent_id) ? page.parent_id : null) === parentId)
      .flatMap((page) => [page, ...inside(page.id)])

  return inside(null)
}

@Injectable()
export class ImportsService {
  private readonly runs = new Map<string, Run>()
  private readonly logger = new Logger('Import')

  constructor(
    @Inject(CONFIG) private readonly config: Config,
    @Inject(MyceliumRepository) private readonly mycelium: MyceliumRepository,
    @Inject(ImportsRepository) private readonly imports: ImportsRepository,
    @Inject(MyceliumGroups) private readonly groups: MyceliumGroups,
    @Inject(ConnectionsRepository) private readonly connections: ConnectionsRepository,
    @Inject(FilesRepository) private readonly files: FilesRepository,
    @Inject(LivePages) private readonly live: LivePages,
    @Inject(EventsService) private readonly events: EventsService,
  ) {}

  async signIn(person: Person): Promise<ImportStatus> {
    this.requireMycelium()

    const running = this.runs.get(person.ownerId)

    if (running && !['waiting', 'signed_out', 'done'].includes(running.state)) {
      return this.status(person)
    }

    if (running) {
      running.isStopped = true
    }

    const code = await this.mycelium.startSignIn()
    const run = this.begin(person, { state: 'waiting', signInUrl: code.verification_uri_complete })
    void this.prepare(run, code)

    return this.status(person)
  }

  status({ ownerId }: Person): ImportStatus {
    const run = this.runs.get(ownerId)

    if (!run) {
      return FORGOTTEN
    }

    const { state, signInUrl, found, progress, error } = run

    return {
      state,
      signInUrl,
      progress,
      error,
      counts: found
        ? {
            artefacts: found.artefacts.length,
            pages: found.pages.length,
            comments: found.artefacts.reduce((total, artefact) => total + artefact.comments.length, 0),
            publicLinks: found.artefacts.filter((artefact) => artefact.public).length,
          }
        : null,
      kinds: found
        ? {
            artefacts: this.kindOf(run, found.artefacts),
            pages: this.kindOf(
              run,
              found.pages.filter((page) => page.layer === null),
            ),
            instructions: this.kindOf(
              run,
              found.pages.filter((page) => page.layer !== null),
            ),
            publicLinks: this.kindOf(
              run,
              found.artefacts.filter((artefact) => artefact.public),
            ),
          }
        : null,
      problems: state === 'reading' ? [] : [...run.problems.values()],
    }
  }

  start(person: Person): ImportStatus {
    const run = this.runs.get(person.ownerId)

    if (run?.state !== 'ready') {
      throw conflict('import_not_ready', 'Mycelium has not been read yet. Wait until it has.')
    }

    run.finished = this.import(run)

    return this.status(person)
  }

  startWith(person: Person, token: string): ImportStatus {
    this.requireMycelium()
    const running = this.runs.get(person.ownerId)

    if (running?.state === 'importing') {
      throw conflict('import_running', 'An import is running. Wait until it finishes, or cancel it.')
    }

    if (running) {
      running.isStopped = true
    }

    const run = this.begin(person, { state: 'importing', token, afterFailure: 'signed_out' })
    run.finished = this.import(run)

    return this.status(person)
  }

  async download(
    { ownerId }: Person,
    id: string,
  ): Promise<{ title: string; mediaType: string; body: Buffer }> {
    const run = this.runs.get(ownerId)
    const artefact = run?.found?.artefacts.find((each) => each.id === id)
    const latest = artefact?.versions.at(-1)
    const body = latest && run?.token ? await this.mycelium.file(run.token, latest.sha256) : undefined

    if (!artefact || !latest || !body) {
      throw notFound('That file')
    }

    return { title: artefact.title, mediaType: latest.media_type, body }
  }

  async stop({ ownerId }: Person): Promise<void> {
    const run = this.runs.get(ownerId)

    if (!run) {
      return
    }

    run.isStopped = true
    await run.finished

    if (this.runs.get(ownerId) === run) {
      this.runs.delete(ownerId)
    }

    this.announce(run)

    if (run.isReadOnly && run.state !== 'done') {
      throw unavailable(
        'mycelium_read_only',
        'The import has stopped, but Mycelium cannot be reached and is still read-only. Allow changes in Mycelium.',
      )
    }
  }

  private requireMycelium(): void {
    if (!this.config.myceliumUrl) {
      throw conflict('import_not_set_up', 'This server is not set up to import from Mycelium.')
    }
  }

  private begin(person: Person, first: Partial<Run>): Run {
    const run: Run = {
      person,
      state: 'waiting',
      signInUrl: null,
      token: undefined,
      found: undefined,
      contents: new Map(),
      problems: new Map(),
      handled: new Set(),
      progress: null,
      error: null,
      isStopped: false,
      isReadOnly: false,
      afterFailure: 'ready',
      finished: Promise.resolve(),
      ...first,
    }
    this.runs.set(person.ownerId, run)
    this.announce(run)

    return run
  }

  private kindOf(run: Run, items: { id: string; title: string }[]): KindProgress {
    return {
      total: items.length,
      done: items.filter(({ id }) => run.handled.has(id)).length,
      problems: items.flatMap(({ id, title }) => {
        const problem = run.problems.get(id)

        return problem ? [{ title, reason: problem.reason }] : []
      }),
    }
  }

  private async prepare(run: Run, code: DeviceCode): Promise<void> {
    try {
      while (!run.token && !run.isStopped) {
        await wait(code.interval)
        run.token = run.isStopped ? undefined : await this.mycelium.tokenFor(code)
      }

      if (!run.isStopped) {
        this.show(run, { state: 'reading', signInUrl: null })
        await this.read(run)
        this.show(run, { state: 'ready', progress: null })
      }
    } catch (error) {
      this.show(run, { state: 'signed_out', signInUrl: null, progress: null, error: this.messageOf(error) })
    }
  }

  private async import(run: Run): Promise<void> {
    const token = run.token ?? ''
    this.show(run, { state: 'importing', error: null })

    try {
      run.isReadOnly = true
      await this.mycelium.setReadOnly(token, true)
      run.found = await this.mycelium.read(token)
      run.problems.clear()
      run.handled.clear()
      await this.save(run)

      if (run.isStopped) {
        await this.allowChanges(run)
      } else {
        this.show(run, { state: 'done', progress: null })
      }
    } catch (error) {
      await this.allowChanges(run)
      this.show(run, { state: run.afterFailure, progress: null, error: this.messageOf(error) })
    }

    this.events.announce(run.person.ownerId, { type: 'groups' })
  }

  private async allowChanges(run: Run): Promise<void> {
    try {
      await this.mycelium.setReadOnly(run.token ?? '', false)
      run.isReadOnly = false
    } catch (error) {
      this.logger.error(`Mycelium is still read-only. ${String(error)}`)
    }
  }

  private async read(run: Run): Promise<void> {
    const found = await this.mycelium.read(run.token ?? '')
    run.found = found
    run.problems.clear()
    run.progress = { done: 0, total: found.artefacts.length }
    this.announce(run)

    const known = await this.imports.items(run.person.ownerId)

    await eachOf(found.artefacts, IMPORT_FILES_AT_ONCE, async (artefact) => {
      if (run.isStopped) {
        return
      }

      await this.attempt(run, artefact, async () => {
        if ((await this.planFor(known, 'artefact', artefact)) !== 'keep') {
          const key = hashOf(artefact)
          run.contents.set(key, run.contents.get(key) ?? (await this.contentOf(run, artefact)))
          await this.addressOf(artefact)
        }
      })
      this.advance(run)
    })

    for (const page of found.pages) {
      await this.attempt(run, page, async () => void (await this.planFor(known, 'page', page)))
    }
  }

  private async save(run: Run): Promise<void> {
    const found = run.found!
    const { ownerId } = run.person
    const known = await this.imports.items(ownerId)
    const places: Places = {
      groups: await this.groups.place(ownerId, found.groups),
      chats: new Map(),
      ids: new Map(),
    }
    run.progress = {
      done: 0,
      total: found.collections.length + found.pages.length + found.artefacts.length,
    }
    this.announce(run)

    const connection = await this.connections.findClient(ownerId, MYCELIUM_CLIENT_ID)
    const network = connection?.network ?? MYCELIUM_NETWORK

    for (const { id, title } of found.chats) {
      const chat = { ownerId, network, externalId: id, name: title }
      places.chats.set(id, await this.connections.chatOf(chat))
    }

    for (const collection of found.collections) {
      await this.handle(run, { id: collection.id, title: collection.name }, () =>
        this.saveCollection(run, collection, known, places),
      )
    }

    for (const page of parentsFirst(found.pages)) {
      await this.handle(run, page, () => this.savePage(run, page, known, places))
    }

    const saveAll = (artefacts: ExportedArtefact[]) =>
      eachOf(artefacts, IMPORT_FILES_AT_ONCE, (artefact) =>
        this.handle(run, artefact, () => this.saveArtefact(run, artefact, known, places)),
      )
    await saveAll(found.artefacts.filter(({ kind }) => kind === 'design_system'))
    await saveAll(found.artefacts.filter(({ kind }) => kind !== 'design_system'))
  }

  private async handle(
    run: Run,
    source: { id: string; title: string },
    work: () => Promise<void>,
  ): Promise<void> {
    if (!run.isStopped) {
      await this.attempt(run, source, work)
      run.handled.add(source.id)
      this.advance(run)
    }
  }

  private async saveCollection(
    { person: { ownerId } }: Run,
    collection: ExportedCollection,
    known: Map<string, ImportedItem>,
    places: Places,
  ): Promise<void> {
    const { id: sourceId, name, builtin, position, access } = collection
    const item = known.get(`collection:${sourceId}`)
    const held = builtin ? await this.imports.builtin(ownerId, builtin) : undefined
    const id = item?.localId ?? held ?? localIdFor(sourceId)
    places.ids.set(sourceId, id)

    if (held && !item) {
      await this.imports.grantFirst(held, this.grantsOf(access, places))

      return
    }

    if ((await this.planFor(known, 'collection', collection)) !== 'keep') {
      await this.imports.saveCollection(
        { id, ownerId, name, builtin, position },
        this.grantsOf(access, places),
      )
      await this.imports.record({
        ownerId,
        kind: 'collection',
        sourceId,
        localId: id,
        sourceHash: hashOf(collection),
      })
    }
  }

  private async savePage(
    { person: { ownerId } }: Run,
    page: ExportedPage,
    known: Map<string, ImportedItem>,
    places: Places,
  ): Promise<void> {
    const id = known.get(`page:${page.id}`)?.localId ?? localIdFor(page.id)
    const collectionId = places.ids.get(page.collection_id)

    if (!collectionId) {
      throw new CannotImport('Its collection is missing')
    }

    const plan = await this.planFor(known, 'page', page)

    if (plan !== 'keep') {
      const title = page.title.slice(0, 300) || 'Untitled'
      const body = toMarkdown(parseMarkdown(page.body))
      const author = authorOf(page.author)
      const groupId =
        page.layer?.startsWith(GROUP_LAYER) && places.groups.get(page.layer.slice(GROUP_LAYER.length))
      const layer = groupId ? `${GROUP_LAYER}${groupId}` : page.layer
      const grants = this.grantsOf(page.access ?? [], places)
      const earlier = page.versions.map((version, index) => ({
        ...authorOf(version.author),
        version: index + 1,
        title: version.title.slice(0, 300) || 'Untitled',
        body: version.body,
        sealed: true,
        createdAt: version.created_at,
        updatedAt: version.created_at,
      }))
      const row = {
        id,
        ownerId,
        collectionId,
        parentId: (page.parent_id && places.ids.get(page.parent_id)) || null,
        title,
        body,
        document: documentOf(body),
        position: page.position,
        version: earlier.length + 1,
        ownAccess: page.access !== null,
        layer,
        editedByKind: author.authorKind,
        editedByName: author.authorName,
        editedAt: page.edited_at,
        createdAt: page.created_at,
      }

      if (plan === 'add') {
        const latest = {
          ...author,
          version: row.version,
          title,
          body,
          sealed: true,
          createdAt: page.edited_at,
          updatedAt: page.edited_at,
        }

        if (layer) {
          await this.imports.deleteSameLayer(ownerId, layer, body)
        }

        await this.imports.savePage({ row, versions: [...earlier, latest], grants })
      } else {
        await this.live.edit(id, author, { title, page: () => parseMarkdown(body) })
        await this.imports.movePage(row, grants)
      }

      await this.imports.record({
        ownerId,
        kind: 'page',
        sourceId: page.id,
        localId: id,
        sourceHash: hashOf(page),
      })
    }

    places.ids.set(page.id, id)
  }

  private async saveArtefact(
    run: Run,
    artefact: ExportedArtefact,
    known: Map<string, ImportedItem>,
    places: Places,
  ): Promise<void> {
    const { ownerId } = run.person
    const { id, kind, title, design_system_id: systemId } = artefact

    if ((await this.planFor(known, 'artefact', artefact)) !== 'keep') {
      const sourceHash = hashOf(artefact)
      const content = run.contents.get(sourceHash) ?? (await this.contentOf(run, artefact))
      const hasSystem = systemId !== null && (await this.imports.stateOf('artefact', systemId)) !== undefined

      await this.imports.saveArtefact({
        ...content,
        row: {
          ...authorOf(artefact.versions[0]!.author),
          id,
          ownerId,
          collectionId: null,
          kind,
          title: title.slice(0, 300) || 'Untitled',
          latestVersion: artefact.versions.at(-1)!.version,
          ownAccess: true,
          designSystemId: hasSystem ? systemId : null,
          connectionId: null,
          chatId: artefact.chat_id,
          createdAt: artefact.created_at,
          updatedAt: artefact.updated_at,
        },
        comments: artefact.comments.map((comment) => ({
          ...authorOf(comment.author),
          id: comment.id,
          parentId: null,
          body: comment.body,
          anchor: comment.anchor ? JSON.stringify(comment.anchor) : null,
          resolved: comment.resolved,
          createdAt: comment.created_at,
        })),
        data: artefact.data.map(({ key, value, updated_at: updatedAt }) => ({
          key,
          value: JSON.stringify(value),
          updatedAt,
        })),
        grants: this.grantsOf(artefact.access, places),
        address: await this.addressOf(artefact),
      })
      await this.imports.record({ ownerId, kind: 'artefact', sourceId: id, localId: id, sourceHash })
      this.events.announce(ownerId, {
        type: 'artefact',
        id,
        version: artefact.versions.at(-1)!.version,
      })
    }
  }

  private async planFor(
    known: Map<string, ImportedItem>,
    kind: 'collection' | 'page' | 'artefact',
    source: ExportedCollection | ExportedPage | ExportedArtefact,
  ): Promise<Plan> {
    const item = known.get(`${kind}:${source.id}`)

    if (!item) {
      const isTaken =
        z.uuid().safeParse(source.id).success && (await this.imports.stateOf(kind, source.id)) !== undefined

      if (isTaken) {
        throw new CannotImport('Its ID is already used here')
      }

      return 'add'
    }

    if (item.sourceHash === hashOf(source)) {
      return 'keep'
    }

    const state = await this.imports.stateOf(kind, item.localId)

    if (state === undefined) {
      throw new CannotImport('It was deleted here')
    }

    if (state !== item.localHash) {
      throw new CannotImport('It was changed here since the last import')
    }

    return 'update'
  }

  private async addressOf({
    id,
    address,
    public: isPublic,
  }: ExportedArtefact): Promise<ArtefactToSave['address']> {
    const isUsable = addressName.safeParse(address).success && (await this.imports.isAddressFree(address, id))

    if (!isUsable && isPublic) {
      throw new CannotImport('Its public address is already used here')
    }

    return isUsable ? { name: address, public: isPublic } : null
  }

  private grantsOf(access: ExportedAccess, { groups, chats }: Places): Grant[] {
    const grants = new Map<string, Grant>()

    for (const { group_id: groupId, chat_id: chatId, level } of access) {
      const kind: Reader['kind'] = groupId ? 'group' : 'chat'
      const id = groupId ? groups.get(groupId) : chats.get(chatId ?? '')

      if (id) {
        grants.set(id, { reader: { kind, id }, level })
      }
    }

    return [...grants.values()]
  }

  private async contentOf(run: Run, { kind, versions }: ExportedArtefact): Promise<Content> {
    const artboards = new Set<string>()
    const saved: Content['versions'] = []
    const latest = versions.at(-1)
    let text = ''

    for (const version of versions) {
      const isLatest = version === latest
      const raw = await this.fileOf(run, version.sha256, isLatest)
      const bytes = await this.stored(run, kind, raw, isLatest, artboards)

      if (isLatest) {
        text = searchableText(kind, bytes)
      }

      saved.push({
        ...authorOf(version.author),
        version: version.version,
        mediaType: version.media_type,
        sha256: await this.files.save(bytes),
        size: bytes.length,
        note: version.note,
        thumbnailSha256: null,
        createdAt: version.created_at,
      })
    }

    return { versions: saved, artboards: [...artboards], text }
  }

  private async stored(
    run: Run,
    kind: ExportedArtefact['kind'],
    raw: Buffer,
    isLatest: boolean,
    artboards: Set<string>,
  ): Promise<Buffer> {
    if (kind !== 'design') {
      try {
        return normalised(kind, raw)
      } catch (error) {
        if (isLatest) {
          throw error
        }

        return raw
      }
    }

    const { design, added, kept } = split(parseDesign(raw))

    for (const html of added.values()) {
      await this.files.save(html)
    }

    for (const sha256 of kept.keys()) {
      if (!(await this.files.has(sha256))) {
        await this.files.save(await this.fileOf(run, sha256, isLatest))
      }
    }

    artboardHashes(design).forEach((sha256) => artboards.add(sha256))

    return added.size > 0 ? Buffer.from(JSON.stringify(design)) : raw
  }

  private async fileOf(run: Run, sha256: string, isLatest: boolean): Promise<Buffer> {
    if (await this.files.has(sha256)) {
      return this.files.read(sha256)
    }

    const content = await this.mycelium.file(run.token ?? '', sha256)
    const which = isLatest ? 'The file' : 'An earlier version'

    if (!content) {
      throw new CannotImport(`${which} is missing`)
    }

    if (sha256Of(content) !== sha256) {
      throw new CannotImport(`${which} is damaged`)
    }

    return content
  }

  private async attempt(
    run: Run,
    { id, title }: { id: string; title: string },
    work: () => Promise<void>,
  ): Promise<void> {
    try {
      await work()
    } catch (error) {
      const isUnavailable = error instanceof Problem && error.getStatus() === 503

      if (isUnavailable) {
        throw error
      }

      if (!(error instanceof CannotImport) && !(error instanceof Problem)) {
        this.logger.error(`${id} was not imported. ${String(error)}`)
      }

      const isDamaged = error instanceof Problem
      const reason =
        error instanceof CannotImport
          ? error.message
          : isDamaged
            ? 'The file is damaged'
            : 'It could not be saved here'
      const isArtefact = run.found?.artefacts.some((artefact) => artefact.id === id) ?? false
      run.problems.set(id, {
        id,
        title,
        reason,
        canDownload: isArtefact && !reason.endsWith('is missing'),
      })
    }
  }

  private advance(run: Run): void {
    if (run.progress) {
      run.progress = { ...run.progress, done: run.progress.done + 1 }

      if (run.progress.done % IMPORT_PROGRESS_STEP === 0) {
        this.announce(run)
      }
    }
  }

  private messageOf(error: unknown): string {
    if (error instanceof Problem) {
      return error.detail
    }

    this.logger.error(`The import failed. ${String(error)}`)

    return 'The import failed. See the server log, then try again.'
  }

  private show(run: Run, change: Partial<Run>): void {
    Object.assign(run, change)
    this.announce(run)
  }

  private announce(run: Run): void {
    this.events.announce(run.person.ownerId, { type: 'import' })
  }
}
