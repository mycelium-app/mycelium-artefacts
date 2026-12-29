import { Inject, Injectable } from '@nestjs/common'

import { EventsService } from '../events/events.service.js'
import { GroupsRepository } from '../groups/groups.repository.js'
import { ImportsRepository } from './imports.repository.js'

@Injectable()
export class MyceliumGroups {
  constructor(
    @Inject(GroupsRepository) private readonly groups: GroupsRepository,
    @Inject(ImportsRepository) private readonly imports: ImportsRepository,
    @Inject(EventsService) private readonly events: EventsService,
  ) {}

  async place(ownerId: string, found: { id: string; name: string }[]): Promise<Map<string, string>> {
    const places = new Map<string, string>()

    if (found.length === 0) {
      return places
    }

    const known = await this.imports.items(ownerId)
    const here = await this.groups.list(ownerId)

    for (const { id, name: fullName } of found) {
      const name = fullName.slice(0, 100)
      const importedId = known.get(`group:${id}`)?.localId
      const existing =
        here.find((group) => group.id === importedId) ??
        here.find((group) => group.name.toLowerCase() === name.toLowerCase())
      const place = existing ?? (await this.groups.create(ownerId, { name }))

      if (!existing) {
        here.push(place)
      }

      await this.imports.record({ ownerId, kind: 'group', sourceId: id, localId: place.id, sourceHash: '' })
      places.set(id, place.id)
    }

    this.events.announce(ownerId, { type: 'groups' })

    return places
  }
}
