import { Inject, Injectable } from '@nestjs/common'
import { concatMap, distinctUntilChanged, filter, type Observable, startWith } from 'rxjs'

import { CLOCK, type Clock } from '../common/clock.js'
import { isUniqueViolation } from '../common/unique.js'
import { ConnectionsRepository } from '../connections/connections.repository.js'
import type { Follower } from '../connections/connections.service.js'
import { ALL_GROUPS_LAYER, GROUP_LAYER } from '../constants.js'
import { type Change, EventsService } from '../events/events.service.js'
import { documentOf } from '../pages/live-pages.js'
import { PagesRepository } from '../pages/pages.repository.js'
import { InstructionsRepository } from './instructions.repository.js'

export type InstructionsForApp = {
  instructions: {
    groups: string[] | null
    title: string
    text: string
    version: number
    editedAt: Date
  }[]
}

const TOUCHING: Change['type'][] = ['page', 'collection', 'groups', 'connections']

@Injectable()
export class InstructionsService {
  constructor(
    @Inject(InstructionsRepository) private readonly instructions: InstructionsRepository,
    @Inject(PagesRepository) private readonly pages: PagesRepository,
    @Inject(ConnectionsRepository) private readonly connections: ConnectionsRepository,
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

  private async current({ ownerId, connectionId }: Follower): Promise<string> {
    await this.addMissing(ownerId)

    const [stored, matches] = await Promise.all([
      this.instructions.list(ownerId),
      this.connections.listGroups(connectionId),
    ])
    const groupsOf = (layer: string) =>
      matches.filter(({ groupId }) => layer === `${GROUP_LAYER}${groupId}`).map((match) => match.externalId)
    const sent: InstructionsForApp = {
      instructions: stored
        .map(({ layer, ...page }) => ({
          ...page,
          groups: layer === ALL_GROUPS_LAYER ? null : groupsOf(layer),
        }))
        .filter(({ groups }) => groups === null || groups.length > 0),
    }

    return JSON.stringify(sent)
  }

  private async addMissing(ownerId: string): Promise<void> {
    const { collectionId, ownerName, pages } = await this.instructions.missing(ownerId)
    const author = { authorKind: 'person', authorName: ownerName } as const

    for (const page of pages) {
      const empty = { ...page, ownerId, collectionId, parentId: null, body: '', document: documentOf('') }

      try {
        await this.pages.create(empty, author, this.clock.now())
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
