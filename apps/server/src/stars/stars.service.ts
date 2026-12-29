import { Inject, Injectable } from '@nestjs/common'

import type { Target } from '../access/access.schemas.js'
import { AccessService } from '../access/access.service.js'
import type { Person } from '../auth/actor.js'
import { EventsService } from '../events/events.service.js'
import { StarsRepository } from './stars.repository.js'

@Injectable()
export class StarsService {
  constructor(
    @Inject(StarsRepository) private readonly stars: StarsRepository,
    @Inject(AccessService) private readonly access: AccessService,
    @Inject(EventsService) private readonly events: EventsService,
  ) {}

  async create(person: Person, target: Target): Promise<void> {
    await this.access.require(person, target, 'view')
    await this.stars.create(person.ownerId, target)
    this.events.announce(person.ownerId, { type: 'stars' })
  }

  async delete(person: Person, target: Target): Promise<void> {
    await this.stars.delete(person.ownerId, target)
    this.events.announce(person.ownerId, { type: 'stars' })
  }
}
