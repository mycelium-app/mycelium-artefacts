import { parseMarkdown } from '@artefacts/page-format/markdown'
import { Inject, Injectable } from '@nestjs/common'

import type { Target } from '../access/access.schemas.js'
import { AccessService } from '../access/access.service.js'
import { ArtefactsService } from '../artefacts/artefacts.service.js'
import type { Person } from '../auth/actor.js'
import { CollectionsService } from '../collections/collections.service.js'
import { conflict, notFound } from '../common/problem.js'
import { isUniqueViolation } from '../common/unique.js'
import { CONFIG, type Config } from '../config/config.js'
import { EventsService } from '../events/events.service.js'
import type { PageSummary } from '../pages/pages.schemas.js'
import { PagesService } from '../pages/pages.service.js'
import { AddressesRepository } from './addresses.repository.js'
import type { Address, AddressChange } from './addresses.schemas.js'

function suggested(title: string): string {
  const name = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 40)
    .replace(/^-+|-+$/g, '')

  return name || 'artefact'
}

export function pagesInside(pages: PageSummary[], root: string): PageSummary[] {
  const children = pages.filter((page) => page.parentId === root)

  return children.flatMap((page) => [page, ...pagesInside(pages, page.id)])
}

export function embeddedArtefacts(body: string): string[] {
  const found = new Set<string>()

  parseMarkdown(body).descendants((node) => {
    if (node.type.name === 'embed' && node.attrs['kind'] === 'artefact') {
      found.add(String(node.attrs['target']))
    }
  })

  return [...found]
}

@Injectable()
export class AddressesService {
  constructor(
    @Inject(CONFIG) private readonly config: Config,
    @Inject(AddressesRepository) private readonly addresses: AddressesRepository,
    @Inject(AccessService) private readonly access: AccessService,
    @Inject(ArtefactsService) private readonly artefacts: ArtefactsService,
    @Inject(PagesService) private readonly pages: PagesService,
    @Inject(CollectionsService) private readonly collections: CollectionsService,
    @Inject(EventsService) private readonly events: EventsService,
  ) {}

  urlOf(name: string): string {
    return `${new URL(this.config.origin).protocol}//${name}.${this.config.pagesDomain}`
  }

  async get(person: Person, target: Target): Promise<Address> {
    const title = await this.titleOf(person, target)
    const saved = await this.addresses.of(target)
    const name = saved?.name ?? (await this.free(suggested(title)))

    return {
      name,
      url: this.urlOf(name),
      isPublic: saved?.isPublic ?? false,
      isSaved: saved !== undefined,
      ...(await this.contents(person, target)),
    }
  }

  async update(person: Person, target: Target, change: AddressChange): Promise<Address> {
    const current = await this.get(person, target)

    try {
      await this.addresses.save(target, change.name ?? current.name, change.isPublic ?? current.isPublic)
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw conflict('address_taken', 'This address is already used. Choose another one.')
      }

      throw error
    }

    this.events.announce(person.ownerId, { type: target.kind, id: target.id })

    return this.get(person, target)
  }

  private async free(name: string): Promise<string> {
    const taken = await this.addresses.startingWith(name)
    let free = name

    for (let number = 2; taken.has(free); number += 1) {
      free = `${name}-${number}`
    }

    return free
  }

  private async titleOf(person: Person, target: Target): Promise<string> {
    await this.access.require(person, target, 'edit')

    if (target.kind === 'artefact') {
      return (await this.artefacts.get(person, target.id)).title
    }

    if (target.kind === 'page') {
      return (await this.pages.get(person, target.id)).title
    }

    const collection = (await this.collections.list(person)).find((each) => each.id === target.id)

    if (!collection) {
      throw notFound('That collection')
    }

    return collection.name
  }

  private async contents(
    person: Person,
    target: Target,
  ): Promise<Pick<Address, 'inside' | 'privateArtefacts'>> {
    if (target.kind === 'artefact') {
      return { inside: [], privateArtefacts: [] }
    }

    const all = await this.pages.list(person)
    const inside =
      target.kind === 'page'
        ? pagesInside(all, target.id)
        : all.filter((page) => page.collectionId === target.id)
    const shown =
      target.kind === 'page' ? [target.id, ...inside.map((page) => page.id)] : inside.map((page) => page.id)
    const bodies = await Promise.all(shown.map((id) => this.pages.get(person, id)))
    const embedded = new Set(bodies.flatMap((page) => embeddedArtefacts(page.body)))
    const artefacts = await this.artefacts.list(person)

    return {
      inside: inside.map((page) => page.title),
      privateArtefacts: artefacts
        .filter((each) => embedded.has(each.id) && !each.isPublic)
        .filter((each) => target.kind === 'page' || each.collectionId !== target.id)
        .map(({ id, title }) => ({ id, title })),
    }
  }
}
