import { Inject, Injectable } from '@nestjs/common'

import { AccessService } from '../access/access.service.js'
import type { Actor, Person } from '../auth/actor.js'
import { CLOCK, type Clock } from '../common/clock.js'
import { placed } from '../common/order.js'
import { conflict, notFound } from '../common/problem.js'
import { EventsService } from '../events/events.service.js'
import { LivePages } from '../pages/live-pages.js'
import { CollectionsRepository } from './collections.repository.js'
import type { Collection, CollectionChange, NewCollection } from './collections.schemas.js'

@Injectable()
export class CollectionsService {
  constructor(
    @Inject(CollectionsRepository) private readonly collections: CollectionsRepository,
    @Inject(LivePages) private readonly live: LivePages,
    @Inject(AccessService) private readonly access: AccessService,
    @Inject(EventsService) private readonly events: EventsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async create(person: Person, request: NewCollection): Promise<Collection> {
    const id = await this.collections.create({ ...request, ownerId: person.ownerId, builtin: null })

    return this.announced(person.ownerId, id)
  }

  async list(actor: Actor): Promise<Collection[]> {
    if (actor.kind === 'person') {
      return this.collections.list(actor.ownerId)
    }

    return actor.reader ? this.collections.list(actor.ownerId, { readerId: actor.reader.id }) : []
  }

  async update(person: Person, id: string, change: CollectionChange): Promise<Collection> {
    await this.access.require(person, { kind: 'collection', id }, 'edit')

    const { position, ...fields } = change

    if (Object.keys(fields).length > 0) {
      await this.requireOwn(person, id)
      await this.collections.update(id, { ...fields, updatedAt: this.clock.now() } as Parameters<
        CollectionsRepository['update']
      >[1])
    }

    if (position !== undefined) {
      const all = await this.collections.list(person.ownerId)
      await this.collections.place(
        placed(
          all.map((each) => each.id),
          id,
          position,
        ),
      )
    }

    return this.announced(person.ownerId, id)
  }

  async delete(person: Person, id: string): Promise<void> {
    await this.access.require(person, { kind: 'collection', id }, 'edit')
    await this.requireOwn(person, id)
    await this.collections.delete(id)
    await this.live.closeMissing()
    this.events.announce(person.ownerId, { type: 'collection', id, deleted: true })
  }

  private async requireOwn(person: Person, id: string): Promise<void> {
    const [collection] = await this.collections.list(person.ownerId, { id })

    if (collection?.builtin) {
      throw conflict('collection_builtin', `${collection.name} is always here, so it cannot be changed.`)
    }
  }

  private async announced(ownerId: string, id: string): Promise<Collection> {
    const [collection] = await this.collections.list(ownerId, { id })

    if (!collection) {
      throw notFound('That collection')
    }

    this.events.announce(ownerId, { type: 'collection', id })

    return collection
  }
}
