import { Inject, Injectable } from '@nestjs/common'

import type { Actor, Agent, Person, Reader } from '../auth/actor.js'
import { CLOCK, type Clock } from '../common/clock.js'
import { conflict, forbidden, notFound } from '../common/problem.js'
import { EventsService } from '../events/events.service.js'
import { GroupsService } from '../groups/groups.service.js'
import { AccessRepository } from './access.repository.js'
import type { Access, AccessRequest, Decision, Level, Target } from './access.schemas.js'

const RANK: Record<Level, number> = { none: 0, view: 1, suggest: 2, edit: 3 }
const NAMES = { artefact: 'artefact', page: 'page', collection: 'collection' } as const

function readerName(agent: Agent): string {
  return agent.reader?.kind === 'chat' ? 'This chat' : "This chat's group"
}

@Injectable()
export class AccessService {
  constructor(
    @Inject(AccessRepository) private readonly access: AccessRepository,
    @Inject(GroupsService) private readonly groups: GroupsService,
    @Inject(EventsService) private readonly events: EventsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async levelOf(actor: Actor, target: Target): Promise<Level> {
    if (actor.kind === 'person') {
      return (await this.access.isOwner(actor.ownerId, target)) ? 'edit' : 'none'
    }

    return actor.reader ? this.access.levelOf(actor.ownerId, target, actor.reader) : 'none'
  }

  async isUndecided({ ownerId, reader }: Agent, target: Target): Promise<boolean> {
    const source = await this.access.sourceOf(ownerId, target)

    if (!source || !reader) {
      return false
    }

    const held = await this.access.levelsHeldBy(source.holder)

    return held.every((each) => each.reader.id !== reader.id)
  }

  async require(actor: Actor, target: Target, needed: Level): Promise<Level> {
    const held = await this.levelOf(actor, target)

    if (RANK[held] >= RANK[needed]) {
      return held
    }

    if (actor.kind === 'person' || !(await this.access.isOwner(actor.ownerId, target))) {
      throw notFound(`That ${NAMES[target.kind]}`)
    }

    throw forbidden(
      'access_required',
      `${readerName(actor)} cannot ${needed === 'view' ? 'open' : 'change'} that ${NAMES[target.kind]}. Call request_access and give a reason.`,
    )
  }

  async get(person: Person, target: Target): Promise<Access> {
    const source = await this.sourceOf(person, target)

    return {
      followsCollection: source.followsCollection,
      collectionId: source.collectionId,
      readers: await this.access.levelsHeldBy(source.holder),
    }
  }

  async setLevel(person: Person, target: Target, reader: Reader, level: Level): Promise<Access> {
    await this.requireReader(person.ownerId, reader)
    await this.access.setLevel(await this.sourceOf(person, target), target, reader, level)
    this.events.announce(person.ownerId, { type: 'access' })

    return this.get(person, target)
  }

  async followCollection(person: Person, target: Target): Promise<Access> {
    const source = await this.sourceOf(person, target)

    if (target.kind === 'collection' || !source.collectionId) {
      throw conflict('no_collection', 'This is not in a collection, so it keeps its own access.')
    }

    await this.access.followCollection({ kind: target.kind, id: target.id })
    this.events.announce(person.ownerId, { type: 'access' })

    return this.get(person, target)
  }

  async request(agent: Agent, target: Target, level: Level, reason: string): Promise<string> {
    if (!agent.reader) {
      throw forbidden('no_reader', 'This connection has no group, so it cannot be given access.')
    }

    if (!(await this.access.isOwner(agent.ownerId, target))) {
      throw notFound(`That ${NAMES[target.kind]}`)
    }

    const held = await this.levelOf(agent, target)

    if (RANK[held] >= RANK[level]) {
      throw conflict(
        'access_held',
        `${readerName(agent)} already has this access to that ${NAMES[target.kind]}.`,
      )
    }

    const id = await this.access.createRequest({
      ownerId: agent.ownerId,
      target,
      reader: agent.reader,
      level,
      reason,
      requestedBy: agent.name,
      connectionId: agent.connectionId,
    })
    this.events.announce(agent.ownerId, { type: 'requests' })

    return id
  }

  openRequests(person: Person): Promise<AccessRequest[]> {
    return this.access.listRequests(person.ownerId, { open: true })
  }

  async decide(person: Person, id: string, decision: Decision): Promise<void> {
    const [request] = await this.access.listRequests(person.ownerId, { id })

    if (!request) {
      throw notFound('That request')
    }

    const granted = decision.decision === 'allow' ? decision.level : null

    if (!(await this.access.decideRequest(id, granted, this.clock.now()))) {
      throw conflict('already_decided', 'This request was already answered.')
    }

    if (granted) {
      await this.setLevel(person, request.target, request.reader, granted)
    }

    this.events.announce(person.ownerId, { type: 'requests' })
  }

  private async requireReader(ownerId: string, reader: Reader): Promise<void> {
    if (reader.kind === 'group') {
      await this.groups.get(ownerId, reader.id)
    } else if (!(await this.access.hasChat(ownerId, reader.id))) {
      throw notFound('That chat')
    }
  }

  private async sourceOf(person: Person, target: Target) {
    const source = await this.access.sourceOf(person.ownerId, target)

    if (!source) {
      throw notFound(`That ${NAMES[target.kind]}`)
    }

    return source
  }
}
