import { parseMarkdown, toMarkdown } from '@artefacts/page-format/markdown'
import { Inject, Injectable } from '@nestjs/common'
import { concatMap, distinctUntilChanged, filter, type Observable, startWith } from 'rxjs'

import { CLOCK, type Clock } from '../common/clock.js'
import { isUniqueViolation } from '../common/unique.js'
import { ConnectionsRepository } from '../connections/connections.repository.js'
import type { AppGroups } from '../connections/connections.schemas.js'
import type { Follower } from '../connections/connections.service.js'
import { ALL_GROUPS_LAYER, ASSISTANT_LAYER, DECISIONS_DAYS, GROUP_LAYER } from '../constants.js'
import { type Change, EventsService } from '../events/events.service.js'
import { documentOf } from '../pages/live-pages.js'
import { PagesRepository } from '../pages/pages.repository.js'
import { SuggestionsRepository } from '../suggestions/suggestions.repository.js'
import { InstructionsRepository, type MissingPages } from './instructions.repository.js'

export type InstructionsForApp = {
  instructions: {
    id: string
    assistant?: string
    groups: string[] | null
    title: string
    text: string
    version: number
    editedAt: Date
  }[]
  decisions: {
    suggestionId: string
    chat: string | null
    outcome: 'accepted' | 'declined'
    reason: string | null
    decidedAt: Date
  }[]
}

const TOUCHING: Change['type'][] = ['page', 'collection', 'groups', 'connections', 'suggestions']

@Injectable()
export class InstructionsService {
  constructor(
    @Inject(InstructionsRepository) private readonly instructions: InstructionsRepository,
    @Inject(PagesRepository) private readonly pages: PagesRepository,
    @Inject(ConnectionsRepository) private readonly connections: ConnectionsRepository,
    @Inject(SuggestionsRepository) private readonly suggestions: SuggestionsRepository,
    @Inject(EventsService) private readonly events: EventsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  of(follower: Follower): Observable<string> {
    return this.events.of(follower.ownerId).pipe(
      filter((change) => TOUCHING.includes(change.type)),
      startWith(undefined),
      concatMap(() => this.current(follower)),
      distinctUntilChanged(),
    )
  }

  async addAssistants(ownerId: string, assistants: AppGroups['assistants']): Promise<void> {
    if (assistants.length > 0) {
      const wanted = assistants.map(({ id, name, text }) => ({
        layer: `${ASSISTANT_LAYER}${id}`,
        title: name,
        text,
      }))
      await this.add(ownerId, await this.instructions.missingAssistants(ownerId, wanted))
    }
  }

  private async current({ ownerId, connectionId, hasAssistants }: Follower): Promise<string> {
    await this.add(ownerId, await this.instructions.missing(ownerId))

    const since = new Date(this.clock.now().getTime() - DECISIONS_DAYS * 24 * 3600 * 1000)
    const [stored, matches, decided] = await Promise.all([
      this.instructions.list(ownerId),
      this.connections.listGroups(connectionId),
      this.suggestions.listDecided(connectionId, since),
    ])
    const groupsOf = (layer: string) =>
      matches.filter(({ groupId }) => layer === `${GROUP_LAYER}${groupId}`).map((match) => match.externalId)
    const sent: InstructionsForApp = {
      instructions: stored
        .map(({ layer, ...page }) => ({
          ...page,
          groups: layer === ALL_GROUPS_LAYER ? null : groupsOf(layer),
          ...(layer.startsWith(ASSISTANT_LAYER) ? { assistant: layer.slice(ASSISTANT_LAYER.length) } : {}),
        }))
        .filter(({ groups, assistant }) =>
          assistant ? hasAssistants : groups === null || groups.length > 0,
        ),
      decisions: decided.map(({ id, chatId, state, decidedAt }) => ({
        suggestionId: id,
        chat: chatId,
        outcome: state === 'accepted' ? 'accepted' : 'declined',
        reason: null,
        decidedAt: decidedAt!,
      })),
    }

    return JSON.stringify(sent)
  }

  private async add(ownerId: string, { collectionId, ownerName, pages }: MissingPages): Promise<void> {
    const author = { authorKind: 'person', authorName: ownerName } as const

    for (const { layer, title, text = '' } of pages) {
      const body = toMarkdown(parseMarkdown(text))
      const page = { layer, title, ownerId, collectionId, parentId: null, body, document: documentOf(body) }

      try {
        await this.pages.create(page, author, this.clock.now())
      } catch (error) {
        if (!isUniqueViolation(error)) {
          throw error
        }
      }
    }

    if (pages.length > 0) {
      this.events.announce(ownerId, { type: 'groups' })
    }
  }
}
