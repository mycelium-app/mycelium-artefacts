import { parseMarkdown, toMarkdown } from '@artefacts/page-format/markdown'
import { mergePages } from '@artefacts/page-format/merge'
import { Inject, Injectable } from '@nestjs/common'

import { AccessService } from '../access/access.service.js'
import type { Target } from '../access/access.schemas.js'
import { type Actor, chatOf, groupOf, type Person } from '../auth/actor.js'
import { CLOCK, type Clock } from '../common/clock.js'
import { conflict, forbidden, notFound } from '../common/problem.js'
import { EventsService } from '../events/events.service.js'
import { SuggestionsRepository } from '../suggestions/suggestions.repository.js'
import { documentOf, LivePages } from './live-pages.js'
import { type Author, PagesRepository } from './pages.repository.js'
import type {
  NewPage,
  Page,
  PageChange,
  PageSummary,
  PageVersion,
  PageWrite,
  PageWritten,
} from './pages.schemas.js'

type ProposedPage = { title: string | null; body: string; baseVersion: number }

const target = (id: string) => ({ kind: 'page', id }) as const
const authorOf = (actor: Actor): Author => ({ authorKind: actor.kind, authorName: actor.name })

@Injectable()
export class PagesService {
  constructor(
    @Inject(PagesRepository) private readonly pages: PagesRepository,
    @Inject(LivePages) private readonly live: LivePages,
    @Inject(SuggestionsRepository) private readonly suggestions: SuggestionsRepository,
    @Inject(AccessService) private readonly access: AccessService,
    @Inject(EventsService) private readonly events: EventsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async create(actor: Actor, request: NewPage): Promise<Page> {
    const { collectionId, parentId, title } = request
    const holder: Target = parentId
      ? { kind: 'page', id: parentId }
      : { kind: 'collection', id: collectionId }
    await this.access.require(actor, holder, 'edit')
    await this.requireWritableCollection(actor.ownerId, collectionId)

    if (parentId) {
      const parent = await this.found(actor.ownerId, parentId)

      if (parent.collectionId !== collectionId) {
        throw notFound('The page to put this one in')
      }
    }

    const body = toMarkdown(parseMarkdown(request.body))
    const id = await this.pages.create(
      { ownerId: actor.ownerId, collectionId, parentId, title, body, document: documentOf(body) },
      authorOf(actor),
      this.clock.now(),
    )

    if (actor.kind === 'agent') {
      await this.pages.seal(id, 1)
    }

    this.events.announce(actor.ownerId, { type: 'page', id, version: 1 })

    return this.withBody(actor.ownerId, id)
  }

  async list(actor: Actor): Promise<PageSummary[]> {
    if (actor.kind === 'person') {
      return this.pages.list(actor.ownerId)
    }

    return actor.reader ? this.pages.list(actor.ownerId, { readerId: actor.reader.id }) : []
  }

  async get(actor: Actor, id: string): Promise<Page> {
    await this.access.require(actor, target(id), 'view')
    await this.live.flush(id)

    const page = await this.withBody(actor.ownerId, id)

    if (actor.kind === 'agent') {
      await this.pages.seal(id, page.version)
    }

    return page
  }

  async isReadOnly(person: Person, id: string): Promise<boolean> {
    return (await this.found(person.ownerId, id)).isReadOnly
  }

  async versions(actor: Actor, id: string): Promise<PageVersion[]> {
    await this.access.require(actor, target(id), 'view')
    await this.live.flush(id)

    return this.pages.listVersions(id)
  }

  async version(actor: Actor, id: string, version: number): Promise<{ title: string; body: string }> {
    await this.access.require(actor, target(id), 'view')

    const found = await this.pages.findVersion(id, version)

    if (!found) {
      throw notFound('That version')
    }

    return found
  }

  async update(person: Person, id: string, { title, place }: PageChange): Promise<PageSummary> {
    await this.access.require(person, target(id), 'edit')
    await this.writable(person.ownerId, id)

    if (place) {
      await this.requireMovable(person.ownerId, id)
      await this.access.require(person, { kind: 'collection', id: place.collectionId }, 'edit')
      await this.requireWritableCollection(person.ownerId, place.collectionId)
      await this.pages.move(person.ownerId, id, place)
      this.events.announce(person.ownerId, { type: 'page', id })
    }

    if (title !== undefined) {
      await this.live.edit(id, authorOf(person), { title })
    }

    return this.found(person.ownerId, id)
  }

  async write(actor: Actor, id: string, request: PageWrite): Promise<PageWritten> {
    const mayPropose =
      actor.kind === 'agent' &&
      actor.isMycelium &&
      (await this.found(actor.ownerId, id)).isInstructions &&
      (await this.access.isUndecided(actor, target(id)))
    const level = mayPropose ? 'suggest' : await this.access.require(actor, target(id), 'suggest')
    await this.writable(actor.ownerId, id)

    const base = await this.pages.findVersion(id, request.base)

    if (!base) {
      throw notFound('The version this change started from')
    }

    const title = request.title === base.title ? undefined : request.title

    if (level === 'suggest') {
      const suggestionId = await this.suggest(actor, id, { ...request, title })

      return { page: await this.withBody(actor.ownerId, id), suggestionId }
    }

    let conflicting: string | undefined

    await this.live.edit(id, authorOf(actor), {
      title,
      page: (current) => {
        const { merged, proposed, hasConflict } = mergePages(
          parseMarkdown(base.body),
          parseMarkdown(request.body),
          current,
        )
        conflicting = hasConflict ? toMarkdown(proposed) : undefined

        return merged
      },
    })

    const page = await this.withBody(actor.ownerId, id)
    await this.pages.seal(id, page.version)

    const suggestionId =
      conflicting === undefined
        ? null
        : await this.suggest(actor, id, { base: page.version, body: conflicting, reason: request.reason })

    return { page, suggestionId }
  }

  async restore(person: Person, id: string, version: number): Promise<Page> {
    const { title, body } = await this.version(person, id, version)
    await this.writable(person.ownerId, id)
    await this.live.flush(id)

    const latest = await this.found(person.ownerId, id)
    await this.pages.seal(id, latest.version)
    await this.live.edit(id, authorOf(person), { title, page: () => parseMarkdown(body) })

    return this.withBody(person.ownerId, id)
  }

  async proposed(
    person: Person,
    id: string,
    proposal: ProposedPage,
  ): Promise<{ title: string; body: string }> {
    const page = await this.get(person, id)
    const base = await this.version(person, id, proposal.baseVersion)
    const { proposed } = mergePages(
      parseMarkdown(base.body),
      parseMarkdown(proposal.body),
      parseMarkdown(page.body),
    )

    return { title: proposal.title ?? page.title, body: toMarkdown(proposed) }
  }

  async accept(person: Person, id: string, proposal: ProposedPage & { author: Author }): Promise<void> {
    await this.access.require(person, target(id), 'edit')
    await this.writable(person.ownerId, id)

    const base = await this.version(person, id, proposal.baseVersion)

    await this.live.edit(id, proposal.author, {
      title: proposal.title ?? undefined,
      page: (current) => mergePages(parseMarkdown(base.body), parseMarkdown(proposal.body), current).proposed,
    })
  }

  async delete(person: Person, id: string): Promise<void> {
    await this.access.require(person, target(id), 'edit')
    await this.writable(person.ownerId, id)
    await this.requireMovable(person.ownerId, id)
    await this.pages.delete(id)
    await this.live.closeMissing()
    this.events.announce(person.ownerId, { type: 'page', id, deleted: true })
  }

  private async suggest(actor: Actor, id: string, { base, title, body, reason }: PageWrite): Promise<string> {
    await this.pages.seal(id, base)

    const suggestionId = await this.suggestions.create({
      ...authorOf(actor),
      ownerId: actor.ownerId,
      artefactId: null,
      pageId: id,
      groupId: groupOf(actor),
      ...chatOf(actor),
      baseVersion: base,
      title: title ?? null,
      body,
      sha256: null,
      reason,
      createdAt: this.clock.now(),
    })
    this.events.announce(actor.ownerId, { type: 'suggestions', id })

    return suggestionId
  }

  private async writable(ownerId: string, id: string): Promise<void> {
    const page = await this.found(ownerId, id)

    if (page.isReadOnly) {
      throw conflict('page_read_only', 'This page is kept in Mycelium. Change it there.')
    }
  }

  private async requireMovable(ownerId: string, id: string): Promise<void> {
    if ((await this.found(ownerId, id)).isInstructions) {
      throw conflict(
        'instructions_fixed',
        'Chats read their instructions from this page, so it stays here. Empty it to give them none.',
      )
    }
  }

  private async requireWritableCollection(ownerId: string, id: string): Promise<void> {
    if (await this.pages.isCollectionReadOnly(ownerId, id)) {
      throw forbidden('collection_read_only', 'The pages in this collection are kept in Mycelium.')
    }
  }

  private async found(ownerId: string, id: string): Promise<PageSummary> {
    const [page] = await this.pages.list(ownerId, { id })

    if (!page) {
      throw notFound('That page')
    }

    return page
  }

  private async withBody(ownerId: string, id: string): Promise<Page> {
    const page = await this.found(ownerId, id)
    const content = await this.pages.findVersion(id, page.version)

    return { ...page, body: content?.body ?? '' }
  }
}
