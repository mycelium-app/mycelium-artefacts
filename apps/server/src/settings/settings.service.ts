import { Inject, Injectable } from '@nestjs/common'

import { ArtefactsService } from '../artefacts/artefacts.service.js'
import type { Person } from '../auth/actor.js'
import { PeopleRepository } from '../auth/people.repository.js'
import { CONFIG, type Config } from '../config/config.js'
import { EventsService } from '../events/events.service.js'
import type { Settings, SettingsChange } from './settings.schemas.js'

@Injectable()
export class SettingsService {
  constructor(
    @Inject(CONFIG) private readonly config: Config,
    @Inject(PeopleRepository) private readonly people: PeopleRepository,
    @Inject(ArtefactsService) private readonly artefacts: ArtefactsService,
    @Inject(EventsService) private readonly events: EventsService,
  ) {}

  async get({ ownerId }: Person): Promise<Settings> {
    return {
      ...(await this.people.settings(ownerId)),
      pagesDomain: this.config.pagesDomain,
      canImport: this.config.myceliumUrl !== undefined,
    }
  }

  async update(person: Person, change: SettingsChange): Promise<Settings> {
    await this.artefacts.requireDesignSystem(person, 'design', change.designSystemId ?? null)
    await this.people.updateSettings(person.ownerId, change)
    this.events.announce(person.ownerId, { type: 'settings' })

    return this.get(person)
  }
}
