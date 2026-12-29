import { parseReference } from '@artefacts/page-format/references'
import { Inject, Injectable } from '@nestjs/common'
import { z } from 'zod'

import type { TargetKind } from '../access/access.schemas.js'
import { AddressesRepository } from '../addresses/addresses.repository.js'
import type { Agent } from '../auth/actor.js'
import { CollectionsService } from '../collections/collections.service.js'
import { badRequest, notFound } from '../common/problem.js'

@Injectable()
export class TargetNames {
  constructor(
    @Inject(AddressesRepository) private readonly addresses: AddressesRepository,
    @Inject(CollectionsService) private readonly collections: CollectionsService,
  ) {}

  target(agent: Agent, kind: TargetKind, name: string): Promise<string> {
    return kind === 'collection' ? this.collection(agent, name) : this.idOf(kind, name)
  }

  artefact(name: string): Promise<string> {
    return this.idOf('artefact', name)
  }

  page(name: string): Promise<string> {
    return this.idOf('page', name)
  }

  async collection(agent: Agent, name: string): Promise<string> {
    const wanted = name.trim().toLowerCase()
    const open = await this.collections.list(agent)
    const [match, another] = open.filter((each) => each.id === wanted || each.name.toLowerCase() === wanted)

    if (match && !another) {
      return match.id
    }

    if (another) {
      throw badRequest('collection_ambiguous', `Several collections are called ${name}. Use an ID.`)
    }

    if (z.uuid().safeParse(wanted).success) {
      return wanted
    }

    const names = open.map((each) => each.name).join(', ')

    throw badRequest(
      'collection_not_found',
      `No collection called ${name} is open here. ${names ? `Collections open here: ${names}.` : 'No collections are open here.'}`,
    )
  }

  private async idOf(kind: Exclude<TargetKind, 'collection'>, name: string): Promise<string> {
    const wanted = name.trim().toLowerCase()

    if (z.uuid().safeParse(wanted).success) {
      return wanted
    }

    const reference = parseReference(wanted)

    if (reference?.kind === kind) {
      return reference.target
    }

    const address = await this.addresses.find(wanted)
    const target = address?.target

    if (target?.kind !== kind) {
      throw notFound(`That ${kind}`)
    }

    return target.id
  }
}
