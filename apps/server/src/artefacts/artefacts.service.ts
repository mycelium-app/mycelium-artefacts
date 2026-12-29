import { Inject, Injectable } from '@nestjs/common'

import { AccessService } from '../access/access.service.js'
import { type Actor, chatOf, groupOf, type Person } from '../auth/actor.js'
import { PeopleRepository } from '../auth/people.repository.js'
import { CLOCK, type Clock } from '../common/clock.js'
import { badRequest, conflict, forbidden, notFound, Problem } from '../common/problem.js'
import {
  ESCAPED_NUL,
  MOST_DATA_KEYS,
  MOST_DATA_STORE_BYTES,
  MOST_DATA_VALUE_BYTES,
  MOST_FILE_BYTES,
} from '../constants.js'
import type { ArtefactKind, AuthorKind } from '../db/schema.js'
import { EventsService } from '../events/events.service.js'
import { SuggestionsRepository } from '../suggestions/suggestions.repository.js'
import { ArtefactsRepository, type SavedContent } from './artefacts.repository.js'
import type {
  Artefact,
  ArtefactChange,
  ArtefactVersion,
  Content,
  ContentVersion,
  DataEntry,
  NewArtefact,
  NewVersion,
  Saved,
} from './artefacts.schemas.js'
import { type Design, merge } from './design-merge.js'
import {
  type ArtboardChange,
  type ArtboardParts,
  artboardHashes,
  findArtboard,
  join,
  parseDesign,
  removeItem,
  setArtboard,
  sha256Of,
  split,
  WITH_HTML,
} from './designs.js'
import { FilesRepository } from './files.repository.js'
import {
  type DesignSystem,
  emptyContent,
  mediaTypeOf,
  normalised,
  parseDesignSystem,
  searchableText,
  withDesignSystem,
} from './kinds.js'

export type Artboard = { id: string; html: string; width: number; height: number }
type Author = { authorKind: AuthorKind; authorName: string }
type ArtefactToCreate = Omit<NewArtefact, 'kind' | 'content'> & {
  kind: ArtefactKind
  content?: Buffer | undefined
  mediaType?: string | undefined
}
type Prepared = { bytes: Buffer; artboards: string[] }
type Proposed = { sha256: string; baseVersion: number; author: Author }

const target = (id: string) => ({ kind: 'artefact', id }) as const
const authorOf = (actor: Actor): Author => ({ authorKind: actor.kind, authorName: actor.name })
const serialised = (design: Design) => Buffer.from(JSON.stringify(design))

function requireSize(bytes: Buffer): void {
  if (bytes.length > MOST_FILE_BYTES) {
    throw new Problem(413, 'artefact_too_large', 'The artefact is larger than 20 MB. Use a smaller file.')
  }
}

@Injectable()
export class ArtefactsService {
  constructor(
    @Inject(ArtefactsRepository) private readonly artefacts: ArtefactsRepository,
    @Inject(FilesRepository) private readonly files: FilesRepository,
    @Inject(SuggestionsRepository) private readonly suggestions: SuggestionsRepository,
    @Inject(PeopleRepository) private readonly people: PeopleRepository,
    @Inject(AccessService) private readonly access: AccessService,
    @Inject(EventsService) private readonly events: EventsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async create(actor: Actor, request: ArtefactToCreate): Promise<Artefact> {
    if (actor.kind === 'agent' && !actor.reader) {
      throw forbidden('no_reader', 'This connection has no group, so it cannot make artefacts.')
    }

    if (request.collectionId) {
      await this.access.require(actor, { kind: 'collection', id: request.collectionId }, 'edit')
    }

    const designSystemId =
      request.designSystemId === undefined && request.kind === 'design'
        ? await this.defaultDesignSystem(actor)
        : (request.designSystemId ?? null)
    await this.requireDesignSystem(actor, request.kind, designSystemId)

    const content = request.content ?? emptyContent(request.kind, request.title)
    const prepared = await this.prepare(request.kind, content, new Set())
    const now = this.clock.now()
    const author = authorOf(actor)
    const saved = await this.stored(request.kind, prepared, author, {
      mediaType: mediaTypeOf(request.kind, request.mediaType),
      note: null,
      now,
    })
    const id = await this.artefacts.create(
      {
        ...author,
        ownerId: actor.ownerId,
        kind: request.kind,
        title: request.title,
        collectionId: request.collectionId,
        ownAccess: !request.collectionId,
        designSystemId,
        connectionId: actor.kind === 'agent' ? actor.connectionId : null,
        chatId: actor.kind === 'agent' ? actor.chatId : null,
        createdAt: now,
        updatedAt: now,
      },
      saved,
      actor.kind === 'agent' && !request.collectionId ? actor.reader : null,
    )

    return this.announced(actor.ownerId, id)
  }

  async list(actor: Actor): Promise<Artefact[]> {
    if (actor.kind === 'person') {
      return this.artefacts.list(actor.ownerId)
    }

    return actor.reader ? this.artefacts.list(actor.ownerId, { readerId: actor.reader.id }) : []
  }

  async get(actor: Actor, id: string): Promise<Artefact> {
    await this.access.require(actor, target(id), 'view')

    return this.found(actor.ownerId, id)
  }

  async versions(actor: Actor, id: string): Promise<ArtefactVersion[]> {
    await this.access.require(actor, target(id), 'view')

    return this.artefacts.listVersions(id)
  }

  async content(
    actor: Actor,
    id: string,
    version: ContentVersion,
    show: ArtboardParts = WITH_HTML,
  ): Promise<Content> {
    const artefact = await this.get(actor, id)
    const row =
      typeof version === 'object'
        ? { sha256: version.proposed, mediaType: artefact.mediaType }
        : await this.artefacts.findVersion(id, version === 'latest' ? artefact.latestVersion : version)

    if (!row) {
      throw notFound('That version')
    }

    const body = await this.shown(artefact.kind, row.sha256, show)

    return { mediaType: row.mediaType, sha256: row.sha256, body }
  }

  async artboard(
    actor: Actor,
    id: string,
    version: ContentVersion,
    wanted: string | null,
  ): Promise<Artboard> {
    const { body } = await this.content(actor, id, version, { references: true, html: false })
    const artboards = parseDesign(body).pages.flatMap((page) =>
      page.items.filter((item) => item.type === 'artboard'),
    )
    const found = wanted === null ? artboards[0] : findArtboard(artboards, wanted)

    if (!found) {
      throw notFound('That artboard')
    }

    const html = await this.files.read(String(found['html_sha256']))

    return {
      id: found.id,
      html: html.toString('utf8'),
      width: Number(found['w'] ?? 0),
      height: Number(found['h'] ?? 0),
    }
  }

  async thumbnail(actor: Actor, id: string, version: number): Promise<Buffer> {
    await this.access.require(actor, target(id), 'view')
    const row = await this.artefacts.findVersion(id, version)

    if (!row?.thumbnailSha256) {
      throw notFound('That picture')
    }

    return this.files.read(row.thumbnailSha256)
  }

  private async shown(kind: ArtefactKind, sha256: string, show: ArtboardParts = WITH_HTML): Promise<Buffer> {
    const bytes = await this.files.read(sha256)

    if (kind !== 'design') {
      return bytes
    }

    const whole = await join(parseDesign(bytes), (artboard) => this.files.read(artboard), show)

    return serialised(whole)
  }

  async update(actor: Actor, id: string, change: ArtefactChange): Promise<Artefact> {
    await this.access.require(actor, target(id), 'edit')

    const artefact = await this.found(actor.ownerId, id)
    const { collectionId, ...fields } = change

    await this.requireDesignSystem(actor, artefact.kind, fields.designSystemId ?? null)

    if (collectionId !== undefined && collectionId !== artefact.collectionId) {
      if (actor.kind === 'agent') {
        throw forbidden('person_moves', 'Only a person can move an artefact to another collection.')
      }

      if (collectionId) {
        await this.access.require(actor, { kind: 'collection', id: collectionId }, 'edit')
      }

      await this.artefacts.move(actor.ownerId, id, collectionId)
    }

    await this.artefacts.update(id, { ...fields, updatedAt: this.clock.now() })

    return this.announced(actor.ownerId, id)
  }

  async save(actor: Actor, id: string, content: Buffer, { base, note }: NewVersion): Promise<Saved> {
    return this.change(actor, id, note, async (artefact) => {
      const prepared = await this.prepare(artefact.kind, content, await this.artefacts.listArtboards(id))

      return { baseVersion: base, prepared }
    })
  }

  async restore(actor: Actor, id: string, version: number): Promise<Saved> {
    const row = await this.artefacts.findVersion(id, version)

    return this.change(actor, id, `Restored version ${version}`, async (artefact) => {
      if (!row) {
        throw notFound('That version')
      }

      return {
        baseVersion: artefact.latestVersion,
        prepared: this.asPrepared(artefact.kind, await this.files.read(row.sha256)),
      }
    })
  }

  async setArtboard(actor: Actor, id: string, change: ArtboardChange): Promise<Saved & { artboard: string }> {
    let artboard = ''
    const saved = await this.editDesign(actor, id, async (design, artefact) => {
      const system = await this.designSystemOf(actor.ownerId, artefact)
      const html = system ? withDesignSystem(change.html, system.system) : change.html
      const edited = setArtboard(design, { ...change, html })
      artboard = edited.id

      return edited.design
    })

    return { ...saved, artboard }
  }

  async removeItem(actor: Actor, id: string, item: string): Promise<Saved> {
    return this.editDesign(actor, id, async (design) => removeItem(design, item))
  }

  async designSystemOf(
    ownerId: string,
    artefact: Artefact,
  ): Promise<{ title: string; system: DesignSystem } | undefined> {
    const system = artefact.designSystemId && (await this.artefacts.find(ownerId, artefact.designSystemId))

    if (!system) {
      return undefined
    }

    return { title: system.title, system: parseDesignSystem(await this.latestContent(system)) }
  }

  async accept(person: Person, id: string, proposed: Proposed): Promise<void> {
    await this.access.require(person, target(id), 'edit')
    await this.commit(person.ownerId, id, proposed.author, null, async (artefact) => {
      const prepared = this.asPrepared(artefact.kind, await this.files.read(proposed.sha256))

      return this.onLatest(artefact, proposed.baseVersion, prepared)
    })
  }

  async delete(person: Person, id: string): Promise<void> {
    await this.access.require(person, target(id), 'edit')
    await this.artefacts.delete(id)
    this.events.announce(person.ownerId, { type: 'artefact', id, deleted: true })
  }

  async putData(actor: Actor, id: string, key: string, value: unknown): Promise<DataEntry> {
    await this.access.require(actor, target(id), 'edit')

    const text = JSON.stringify(value)

    if (text === undefined || ESCAPED_NUL.test(text)) {
      throw badRequest('data_invalid', 'Send a JSON value without NUL characters.')
    }

    const size = Buffer.byteLength(text)

    if (size > MOST_DATA_VALUE_BYTES) {
      throw new Problem(413, 'data_too_large', 'The value is larger than 1 MB. Store less.')
    }

    const beside = await this.artefacts.dataUsedBeside(id, key)

    if (beside.keys >= MOST_DATA_KEYS || beside.bytes + size > MOST_DATA_STORE_BYTES) {
      throw new Problem(413, 'data_store_full', 'The data store is full. Store less.')
    }

    const entry = await this.artefacts.putData(id, key, text, this.clock.now())
    this.events.announce(actor.ownerId, { type: 'data', id })

    return entry
  }

  async listData(actor: Actor, id: string): Promise<DataEntry[]> {
    await this.access.require(actor, target(id), 'view')

    return this.artefacts.listData(id)
  }

  private async editDesign(
    actor: Actor,
    id: string,
    edit: (design: Design, artefact: Artefact) => Promise<Design>,
  ): Promise<Saved> {
    return this.change(actor, id, null, async (artefact) => {
      if (artefact.kind !== 'design') {
        throw badRequest('not_a_design', 'That artefact is not a design.')
      }

      const edited = await edit(parseDesign(await this.latestContent(artefact)), artefact)
      const prepared = await this.prepare(
        'design',
        serialised(edited),
        await this.artefacts.listArtboards(id),
      )

      return { baseVersion: artefact.latestVersion, prepared }
    })
  }

  private async change(
    actor: Actor,
    id: string,
    note: string | null,
    build: (artefact: Artefact) => Promise<{ baseVersion: number; prepared: Prepared }>,
  ): Promise<Saved> {
    const level = await this.access.require(actor, target(id), 'suggest')
    const author = authorOf(actor)

    if (level === 'edit') {
      const artefact = await this.commit(actor.ownerId, id, author, note, async (latest) => {
        const { baseVersion, prepared } = await build(latest)

        return this.onLatest(latest, baseVersion, prepared)
      })

      return { outcome: 'saved', artefact }
    }

    const { baseVersion, prepared } = await build(await this.found(actor.ownerId, id))
    const sha256 = await this.files.save(prepared.bytes)

    await this.artefacts.linkArtboards(id, prepared.artboards)

    const suggestionId = await this.suggestions.create({
      ...author,
      ownerId: actor.ownerId,
      artefactId: id,
      pageId: null,
      groupId: groupOf(actor),
      ...chatOf(actor),
      baseVersion,
      title: null,
      body: null,
      sha256,
      reason: note ?? '',
      createdAt: this.clock.now(),
    })
    this.events.announce(actor.ownerId, { type: 'suggestions', id })

    return { outcome: 'suggested', suggestionId }
  }

  private async commit(
    ownerId: string,
    id: string,
    author: Author,
    note: string | null,
    build: (latest: Artefact) => Promise<Prepared>,
  ): Promise<Artefact> {
    const artefact = await this.found(ownerId, id)
    const prepared = await build(artefact)

    if (sha256Of(prepared.bytes) === (await this.latestHash(artefact))) {
      return artefact
    }

    const now = this.clock.now()
    const content = await this.stored(artefact.kind, prepared, author, {
      mediaType: artefact.mediaType,
      note,
      now,
    })

    if (await this.artefacts.addVersion(id, artefact.latestVersion, content, now)) {
      return this.announced(ownerId, id)
    }

    return this.commit(ownerId, id, author, note, build)
  }

  private async onLatest(artefact: Artefact, base: number, ours: Prepared): Promise<Prepared> {
    if (base === artefact.latestVersion) {
      return ours
    }

    const baseRow = await this.artefacts.findVersion(artefact.id, base)

    if (!baseRow) {
      throw notFound('The version this change started from')
    }

    if (artefact.kind !== 'design') {
      throw conflict(
        'changed_since',
        `This was changed after version ${base}. Open version ${artefact.latestVersion}, then make your change again.`,
      )
    }

    const merged = merge(
      parseDesign(await this.files.read(baseRow.sha256)),
      parseDesign(ours.bytes),
      parseDesign(await this.latestContent(artefact)),
    )

    return this.asPrepared('design', serialised(merged))
  }

  private async prepare(kind: ArtefactKind, content: Buffer, known: Set<string>): Promise<Prepared> {
    if (kind === 'file' && content.length === 0) {
      throw badRequest('file_empty', 'The file is empty. Choose another file.')
    }

    const bytes = normalised(kind, content)

    if (kind !== 'design') {
      requireSize(bytes)

      return { bytes, artboards: [] }
    }

    const { design, added, kept } = split(parseDesign(bytes))
    const missing = [...kept].find(([sha256]) => !known.has(sha256))

    if (missing) {
      throw badRequest(
        'artboard_html_missing',
        `The artboard "${missing[1]}" has no HTML stored in this design. Send its html.`,
      )
    }

    const document = serialised(design)
    requireSize(document)

    for (const artboard of added.values()) {
      await this.files.save(artboard)
    }

    return { bytes: document, artboards: artboardHashes(design) }
  }

  private asPrepared(kind: ArtefactKind, bytes: Buffer): Prepared {
    return { bytes, artboards: kind === 'design' ? artboardHashes(parseDesign(bytes)) : [] }
  }

  private async stored(
    kind: ArtefactKind,
    prepared: Prepared,
    author: Author,
    version: { mediaType: string; note: string | null; now: Date },
  ): Promise<SavedContent> {
    return {
      version: {
        ...author,
        mediaType: version.mediaType,
        sha256: await this.files.save(prepared.bytes),
        size: prepared.bytes.length,
        note: version.note,
        createdAt: version.now,
      },
      artboards: prepared.artboards,
      text: searchableText(kind, prepared.bytes),
    }
  }

  async requireDesignSystem(actor: Actor, kind: ArtefactKind, id: string | null): Promise<void> {
    if (!id) {
      return
    }

    if (kind !== 'design') {
      throw badRequest('design_system_not_for_kind', 'Only a design can use a design system.')
    }

    const system = await this.get(actor, id)

    if (system.kind !== 'design_system') {
      throw badRequest('design_system_invalid', 'Choose a design system from the list.')
    }
  }

  private async defaultDesignSystem(actor: Actor): Promise<string | null> {
    const { designSystemId } = await this.people.settings(actor.ownerId)

    if (!designSystemId) {
      return null
    }

    const level = await this.access.levelOf(actor, target(designSystemId))

    return level === 'none' ? null : designSystemId
  }

  private async latestHash(artefact: Artefact): Promise<string> {
    const row = await this.artefacts.findVersion(artefact.id, artefact.latestVersion)

    if (!row) {
      throw notFound('That version')
    }

    return row.sha256
  }

  private async latestContent(artefact: Artefact): Promise<Buffer> {
    return this.files.read(await this.latestHash(artefact))
  }

  private async found(ownerId: string, id: string): Promise<Artefact> {
    const artefact = await this.artefacts.find(ownerId, id)

    if (!artefact) {
      throw notFound('That artefact')
    }

    return artefact
  }

  private async announced(ownerId: string, id: string): Promise<Artefact> {
    const artefact = await this.found(ownerId, id)
    this.events.announce(ownerId, { type: 'artefact', id, version: artefact.latestVersion })

    return artefact
  }
}
