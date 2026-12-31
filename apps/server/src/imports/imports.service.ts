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
import { conflict, Problem, unavailable } from '../common/problem.js'
import { Slots } from '../common/slots.js'
import { CONFIG, type Config } from '../config/config.js'
import { ConnectionsRepository } from '../connections/connections.repository.js'
import {
  GROUP_LAYER,
  IMPORT_FILES_AT_ONCE,
  MOST_IMPORTED_VERSIONS,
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
  type SavedArtefact,
} from './imports.repository.js'
import type {
  ExportedAccess,
  ExportedArtefact,
  ExportedAuthor,
  ExportedCollection,
  ExportedPage,
  ImportStatus,
  KindProgress,
  MyceliumExport,
} from './imports.schemas.js'
import { MyceliumGroups } from './mycelium-groups.service.js'
import { MyceliumRepository } from './mycelium.repository.js'

type Content = Pick<ArtefactToSave, 'versions' | 'artboards' | 'text'>
type Plan = 'add' | 'update' | 'keep'
type Run = {
  person: Person
  state: ImportStatus['state']
  token: string
  found: MyceliumExport | undefined
  problems: Map<string, string>
  handled: Set<string>
  error: string | null
  isStopped: boolean
  isReadOnly: boolean
  finished: Promise<void>
}
type Places = { groups: Map<string, string>; chats: Map<string, string>; ids: Map<string, string> }

class CannotImport extends Error {}

const FORGOTTEN: ImportStatus = { state: 'signed_out', kinds: null, olderVersionsLeft: 0, error: null }

const hashOf = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const authorOf = ({ kind, name }: ExportedAuthor) => ({ authorKind: kind, authorName: name })
const titleOf = ({ title }: { title: string }) => title.slice(0, 300) || 'Untitled'
const localIdFor = (sourceId: string) => (z.uuid().safeParse(sourceId).success ? sourceId : randomUUID())

function parentsFirst(pages: ExportedPage[]): ExportedPage[] {
  const ids = new Set(pages.map((page) => page.id))
  const inside = (parentId: string | null): ExportedPage[] =>
    pages
      .filter((page) => (page.parent_id && ids.has(page.parent_id) ? page.parent_id : null) === parentId)
      .flatMap((page) => [page, ...inside(page.id)])

  return inside(null)
}

function isSame(here: SavedArtefact, source: ExportedArtefact): boolean {
  const factsOf = (
    artefact: Pick<SavedArtefact, 'kind' | 'title' | 'latestVersion'>,
    [createdAt, updatedAt]: Date[],
    comments: SavedArtefact['comments'],
    data: SavedArtefact['data'],
  ) =>
    JSON.stringify([
      artefact.kind,
      artefact.title,
      artefact.latestVersion,
      createdAt,
      updatedAt,
      comments.map(({ id, resolved }) => `${id} ${resolved}`).toSorted(),
      data.map(({ key, updatedAt: changedAt }) => `${changedAt.toISOString()} ${key}`).toSorted(),
    ])
  const created = new Map(source.versions.map((version) => [version.version, version.created_at.getTime()]))

  return (
    here.versions.every(({ version, createdAt }) => created.get(version) === createdAt.getTime()) &&
    factsOf(here, [here.createdAt, here.updatedAt], here.comments, here.data) ===
      factsOf(
        { kind: source.kind, title: titleOf(source), latestVersion: source.versions.at(-1)!.version },
        [source.created_at, source.updated_at],
        source.comments,
        source.data.map(({ key, updated_at: updatedAt }) => ({ key, updatedAt })),
      )
  )
}

@Injectable()
export class ImportsService {
  private readonly runs = new Map<string, Run>()
  private readonly slots = new Slots(IMPORT_FILES_AT_ONCE)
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

  status({ ownerId }: Person): ImportStatus {
    const run = this.runs.get(ownerId)

    if (!run) {
      return FORGOTTEN
    }

    const { state, found, error } = run

    return {
      state,
      error,
      olderVersionsLeft: (found?.artefacts ?? []).reduce(
        (left, { versions }) => left + Math.max(0, versions.length - MOST_IMPORTED_VERSIONS),
        0,
      ),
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
    }
  }

  start(person: Person, token: string): ImportStatus {
    if (!this.config.myceliumUrl) {
      throw conflict('import_not_set_up', 'This server is not set up to import from Mycelium.')
    }

    const running = this.runs.get(person.ownerId)

    if (running?.state === 'importing') {
      throw conflict('import_running', 'An import is running. Wait until it finishes, or cancel it.')
    }

    const run: Run = {
      person,
      state: 'importing',
      token,
      found: undefined,
      problems: new Map(),
      handled: new Set(),
      error: null,
      isStopped: false,
      isReadOnly: false,
      finished: Promise.resolve(),
    }
    this.runs.set(person.ownerId, run)
    run.finished = this.import(run)

    return this.status(person)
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

    if (run.isReadOnly && run.state !== 'done') {
      throw unavailable(
        'mycelium_read_only',
        'The import has stopped, but Mycelium cannot be reached and is still read-only. Allow changes in Mycelium.',
      )
    }
  }

  private kindOf(run: Run, items: { id: string; title: string }[]): KindProgress {
    return {
      total: items.length,
      done: items.filter(({ id }) => run.handled.has(id)).length,
      problems: items.flatMap(({ id, title }) => {
        const reason = run.problems.get(id)

        return reason ? [{ title, reason }] : []
      }),
    }
  }

  private async import(run: Run): Promise<void> {
    try {
      run.isReadOnly = true
      await this.mycelium.setReadOnly(run.token, true)
      run.found = await this.mycelium.read(run.token)
      await this.save(run, run.found)

      if (run.isStopped) {
        await this.allowChanges(run)
      } else {
        run.state = 'done'
      }
    } catch (error) {
      await this.allowChanges(run)
      Object.assign(run, { state: 'signed_out', error: this.messageOf(error) })
    }

    this.events.announce(run.person.ownerId, { type: 'groups' })
  }

  private async allowChanges(run: Run): Promise<void> {
    try {
      await this.mycelium.setReadOnly(run.token, false)
      run.isReadOnly = false
    } catch (error) {
      this.logger.error(`Mycelium is still read-only. ${String(error)}`)
    }
  }

  private async save(run: Run, found: MyceliumExport): Promise<void> {
    const { ownerId } = run.person
    const known = await this.imports.items(ownerId)
    const places: Places = {
      groups: await this.groups.place(ownerId, found.groups),
      chats: new Map(),
      ids: new Map(),
    }

    const connection = await this.connections.findClient(ownerId, MYCELIUM_CLIENT_ID)
    const network = connection?.network ?? MYCELIUM_NETWORK

    for (const { id, title } of found.chats) {
      const chat = { ownerId, network, externalId: id, name: title }
      places.chats.set(id, await this.connections.chatOf(chat))
    }

    for (const collection of found.collections) {
      await this.handle(run, collection, () => this.saveCollection(run, collection, known, places))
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

  private async handle(run: Run, source: { id: string }, work: () => Promise<void>): Promise<void> {
    if (!run.isStopped) {
      await this.attempt(run, source, work)
      run.handled.add(source.id)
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
      const title = titleOf(page)
      const body = toMarkdown(parseMarkdown(page.body))
      const author = authorOf(page.author)
      const groupId =
        page.layer?.startsWith(GROUP_LAYER) && places.groups.get(page.layer.slice(GROUP_LAYER.length))
      const layer = groupId ? `${GROUP_LAYER}${groupId}` : page.layer
      const grants = this.grantsOf(page.access ?? [], places)
      const earlier = page.versions.map((version, index) => ({
        ...authorOf(version.author),
        version: index + 1,
        title: titleOf(version),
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
    const { id, kind, design_system_id: systemId } = artefact
    const sourceHash = hashOf(artefact)
    const unrecorded = known.has(`artefact:${id}`) ? undefined : await this.imports.artefact(ownerId, id)

    if (unrecorded && isSame(unrecorded, artefact)) {
      await this.imports.record({ ownerId, kind: 'artefact', sourceId: id, localId: id, sourceHash })

      return
    }

    if ((await this.planFor(known, 'artefact', artefact)) !== 'keep') {
      const content = await this.contentOf(run, artefact)
      const hasSystem = systemId !== null && (await this.imports.stateOf('artefact', systemId)) !== undefined

      await this.imports.saveArtefact({
        ...content,
        row: {
          ...authorOf(artefact.versions[0]!.author),
          id,
          ownerId,
          collectionId: null,
          kind,
          title: titleOf(artefact),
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
    const newest = versions.slice(-MOST_IMPORTED_VERSIONS)
    const latest = newest.at(-1)
    const saved: Content['versions'] = []
    const artboards = new Map<string, boolean>()
    let text = ''

    await eachOf([...newest.entries()], IMPORT_FILES_AT_ONCE, async ([index, version]) => {
      const isLatest = version === latest
      const raw = await this.fileOf(run, version.sha256, isLatest)
      const bytes = await this.stored(kind, raw, isLatest, artboards)

      if (isLatest) {
        text = searchableText(kind, bytes)
      }

      saved[index] = {
        ...authorOf(version.author),
        version: version.version,
        mediaType: version.media_type,
        sha256: await this.files.save(bytes),
        size: bytes.length,
        note: version.note,
        thumbnailSha256: null,
        createdAt: version.created_at,
      }
    })

    await eachOf([...artboards], IMPORT_FILES_AT_ONCE, async ([sha256, isInLatest]) => {
      if (!(await this.files.has(sha256))) {
        await this.files.save(await this.fileOf(run, sha256, isInLatest))
      }
    })

    return { versions: saved, artboards: [...artboards.keys()], text }
  }

  private async stored(
    kind: ExportedArtefact['kind'],
    raw: Buffer,
    isLatest: boolean,
    artboards: Map<string, boolean>,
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

    const { design, added } = split(parseDesign(raw))

    for (const html of added.values()) {
      await this.files.save(html)
    }

    for (const sha256 of artboardHashes(design)) {
      artboards.set(sha256, isLatest || artboards.get(sha256) === true)
    }

    return added.size > 0 ? Buffer.from(JSON.stringify(design)) : raw
  }

  private async fileOf(run: Run, sha256: string, isLatest: boolean): Promise<Buffer> {
    if (await this.files.has(sha256)) {
      return this.files.read(sha256)
    }

    const content = await this.slots.run(() => this.mycelium.file(run.token, sha256))
    const which = isLatest ? 'The file' : 'An earlier version'

    if (!content) {
      throw new CannotImport(`${which} is missing`)
    }

    if (sha256Of(content) !== sha256) {
      throw new CannotImport(`${which} is damaged`)
    }

    return content
  }

  private async attempt(run: Run, { id }: { id: string }, work: () => Promise<void>): Promise<void> {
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
      run.problems.set(id, reason)
    }
  }

  private messageOf(error: unknown): string {
    if (error instanceof Problem) {
      return error.detail
    }

    this.logger.error(`The import failed. ${String(error)}`)

    return 'The import failed. See the server log, then try again.'
  }
}
