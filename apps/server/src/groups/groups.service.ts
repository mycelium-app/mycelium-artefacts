import { Inject, Injectable } from '@nestjs/common'

import { conflict, notFound } from '../common/problem.js'
import { isUniqueViolation } from '../common/unique.js'
import { EventsService } from '../events/events.service.js'
import { type Group, GroupsRepository } from './groups.repository.js'
import type { ChangeGroup, NewGroup } from './groups.schemas.js'

@Injectable()
export class GroupsService {
  constructor(
    @Inject(GroupsRepository) private readonly groups: GroupsRepository,
    @Inject(EventsService) private readonly events: EventsService,
  ) {}

  create(ownerId: string, group: NewGroup): Promise<Group> {
    return this.saved(ownerId, () => this.groups.create(ownerId, group))
  }

  list(ownerId: string): Promise<Group[]> {
    return this.groups.list(ownerId)
  }

  async get(ownerId: string, id: string): Promise<Group> {
    const group = await this.groups.find(ownerId, id)

    if (!group) {
      throw notFound('That group')
    }

    return group
  }

  async update(ownerId: string, id: string, change: ChangeGroup): Promise<Group> {
    if (Object.values(change).every((value) => value === undefined)) {
      return this.get(ownerId, id)
    }

    const group = await this.saved(ownerId, () => this.groups.update(ownerId, id, change))

    if (!group) {
      throw notFound('That group')
    }

    return group
  }

  async delete(ownerId: string, id: string, moveTo: string | undefined): Promise<void> {
    await this.get(ownerId, id)

    if (moveTo) {
      await this.get(ownerId, moveTo)
      await this.groups.handOver(id, moveTo)
    }

    if (!(await this.groups.delete(ownerId, id))) {
      throw notFound('That group')
    }

    this.events.announce(ownerId, { type: 'groups' })
  }

  private async saved<T>(ownerId: string, save: () => Promise<T>): Promise<T> {
    try {
      const saved = await save()
      this.events.announce(ownerId, { type: 'groups' })

      return saved
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw conflict('group_exists', 'A group with this name already exists. Choose another name.')
      }

      throw error
    }
  }
}
