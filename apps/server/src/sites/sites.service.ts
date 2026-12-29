import { parseMarkdown } from '@artefacts/page-format/markdown'
import { parseReference, referenceAddress } from '@artefacts/page-format/references'
import { Inject, Injectable } from '@nestjs/common'
import { filter, type Observable } from 'rxjs'
import { z } from 'zod'

import type { Target } from '../access/access.schemas.js'
import { AccessRepository } from '../access/access.repository.js'
import { type SavedAddress, AddressesRepository } from '../addresses/addresses.repository.js'
import { AddressesService, pagesInside } from '../addresses/addresses.service.js'
import type { Artefact } from '../artefacts/artefacts.schemas.js'
import { ArtefactsService } from '../artefacts/artefacts.service.js'
import type { Person } from '../auth/actor.js'
import { AuthService } from '../auth/auth.service.js'
import { PeopleRepository } from '../auth/people.repository.js'
import { hashToken, seal, unseal } from '../auth/tokens.js'
import { CollectionsService } from '../collections/collections.service.js'
import { CLOCK, type Clock } from '../common/clock.js'
import { notFound } from '../common/problem.js'
import { CONFIG, type Config } from '../config/config.js'
import { SITE_TICKET_SECONDS } from '../constants.js'
import { type Change, EventsService } from '../events/events.service.js'
import type { PageSummary } from '../pages/pages.schemas.js'
import { PagesService } from '../pages/pages.service.js'
import type { SearchHit } from '../search/search.schemas.js'
import { SearchService } from '../search/search.service.js'

const ticket = z.object({ name: z.string(), session: z.string(), expiresAt: z.number() })
const visit = ticket.omit({ expiresAt: true })

export type Site = SavedAddress & { owner: Person; isOwner: boolean }
export type SitePage = { id: string; parentId: string | null; title: string; editedAt: Date }
export type SiteArtefact = Pick<
  Artefact,
  'id' | 'kind' | 'title' | 'mediaType' | 'size' | 'latestVersion' | 'hasThumbnail' | 'updatedAt'
>
export type SiteContents = {
  kind: Target['kind']
  title: string
  description: string
  icon: string | null
  colour: string | null
  isOwner: boolean
  pages: SitePage[]
  artefacts: SiteArtefact[]
  artefact: SiteArtefact | null
}
export type SiteReference = { title: string; artefact: SiteArtefact | null; url: string | null }
export type SitePageContent = SitePage & {
  body: string
  references: Record<string, SiteReference>
}

const summary = ({
  id,
  kind,
  title,
  mediaType,
  size,
  latestVersion,
  hasThumbnail,
  updatedAt,
}: Artefact): SiteArtefact => ({
  id,
  kind,
  title,
  mediaType,
  size,
  latestVersion,
  hasThumbnail,
  updatedAt,
})

@Injectable()
export class SitesService {
  constructor(
    @Inject(CONFIG) private readonly config: Config,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(AddressesRepository) private readonly saved: AddressesRepository,
    @Inject(AddressesService) private readonly addresses: AddressesService,
    @Inject(AccessRepository) private readonly access: AccessRepository,
    @Inject(PeopleRepository) private readonly people: PeopleRepository,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(ArtefactsService) private readonly artefacts: ArtefactsService,
    @Inject(PagesService) private readonly pages: PagesService,
    @Inject(CollectionsService) private readonly collections: CollectionsService,
    @Inject(SearchService) private readonly finder: SearchService,
    @Inject(EventsService) private readonly events: EventsService,
  ) {}

  nameIn(host: string): string | undefined {
    const domain = this.config.pagesDomain

    if (host === domain) {
      return ''
    }

    return host.endsWith(`.${domain}`) ? host.slice(0, -domain.length - 1) : undefined
  }

  async open(
    name: string,
    cookie: string | undefined,
  ): Promise<{ site: Site } | { refused: 'missing' | 'sign_in' | 'other_person' }> {
    const address = await this.saved.find(name)
    const owner = address && (await this.access.ownerOf(address.target))

    if (!address || !owner) {
      return { refused: 'missing' }
    }

    const visitor = await this.visitor(name, cookie)
    const isOwner = visitor?.ownerId === owner.ownerId

    if (address.isPublic || isOwner) {
      return { site: { ...address, owner, isOwner } }
    }

    return { refused: visitor ? 'other_person' : 'sign_in' }
  }

  async ticketFor(name: string, sessionToken: string): Promise<string | undefined> {
    const person = await this.auth.personOf(sessionToken)

    return person && this.sealed('site-ticket', name, sessionToken)
  }

  enter(name: string, given: string): string | undefined {
    const { data } = ticket.safeParse(unseal(this.config.sessionSecret, 'site-ticket', given))

    if (!data || data.name !== name || data.expiresAt < this.clock.now().getTime()) {
      return undefined
    }

    return seal(this.config.sessionSecret, 'site-visit', { name, session: data.session })
  }

  async contents(site: Site): Promise<SiteContents> {
    const { kind, id } = site.target
    const pages = await this.pagesOf(site)
    const artefact = kind === 'artefact' ? await this.artefacts.get(site.owner, id) : null
    const collections = kind === 'collection' ? await this.collections.list(site.owner) : []
    const collection = collections.find((each) => each.id === id)
    const artefacts = collection ? await this.artefacts.list(site.owner) : []
    const title = artefact?.title ?? collection?.name ?? pages.find((each) => each.id === id)?.title ?? ''

    return {
      kind,
      title,
      description: collection?.description ?? '',
      icon: collection?.icon ?? null,
      colour: collection?.colour ?? null,
      isOwner: site.isOwner,
      artefacts: artefacts.filter((each) => each.collectionId === id).map(summary),
      pages: pages.map(({ id: pageId, parentId, title: name, editedAt }) => ({
        id: pageId,
        parentId: pageId === id ? null : parentId,
        title: name,
        editedAt,
      })),
      artefact: artefact && summary(artefact),
    }
  }

  async page(site: Site, id: string): Promise<SitePageContent> {
    const inside = await this.pagesOf(site)

    if (!inside.some((page) => page.id === id)) {
      throw notFound('That page')
    }

    const page = await this.pages.get(site.owner, id)

    return {
      id,
      parentId: page.parentId,
      title: page.title,
      body: page.body,
      editedAt: page.editedAt,
      references: await this.references(site, page.body, inside),
    }
  }

  async artefact(site: Site, id: string): Promise<SiteArtefact> {
    const found = await this.openArtefact(site, id)

    if (!found) {
      throw notFound('That artefact')
    }

    return summary(found)
  }

  async search(site: Site, q: string): Promise<SearchHit[]> {
    const { kind, id } = site.target

    if (kind === 'artefact') {
      return []
    }

    const inside = await this.pagesOf(site)
    const collectionId = kind === 'collection' ? id : (await this.pages.get(site.owner, id)).collectionId
    const hits = await this.finder.search(site.owner, { q, collectionId })

    return hits
      .filter((hit) =>
        hit.kind === 'page' ? inside.some((page) => page.id === hit.id) : kind === 'collection',
      )
      .map((hit) => ({ ...hit, collectionId: null, collectionName: null }))
  }

  changes(site: Site): Observable<Change> {
    return this.events
      .of(site.owner.ownerId)
      .pipe(filter(({ type }) => ['artefact', 'page', 'collection', 'data'].includes(type)))
  }

  private async visitor(name: string, cookie: string | undefined): Promise<Person | undefined> {
    const { data } = visit.safeParse(cookie && unseal(this.config.sessionSecret, 'site-visit', cookie))

    return data?.name === name ? this.people.findBySession(data.session, this.clock.now()) : undefined
  }

  private sealed(purpose: string, name: string, sessionToken: string): string {
    return seal(this.config.sessionSecret, purpose, {
      name,
      session: hashToken(sessionToken),
      expiresAt: this.clock.now().getTime() + SITE_TICKET_SECONDS * 1000,
    } satisfies z.infer<typeof ticket>)
  }

  private async pagesOf({ target, owner }: Site): Promise<PageSummary[]> {
    if (target.kind === 'artefact') {
      return []
    }

    const all = await this.pages.list(owner)

    return target.kind === 'collection'
      ? all.filter((page) => page.collectionId === target.id)
      : [...all.filter((page) => page.id === target.id), ...pagesInside(all, target.id)]
  }

  private async openArtefact({ target, owner }: Site, id: string): Promise<Artefact | undefined> {
    const all = await this.artefacts.list(owner)
    const found = all.find((each) => each.id === id)
    const isInside =
      target.kind === 'artefact'
        ? target.id === id
        : found?.isPublic || (target.kind === 'collection' && found?.collectionId === target.id)

    return isInside ? found : undefined
  }

  private async references(
    site: Site,
    body: string,
    inside: PageSummary[],
  ): Promise<SitePageContent['references']> {
    const [artefacts, pages] = await Promise.all([
      this.artefacts.list(site.owner),
      this.pages.list(site.owner),
    ])
    const found: SitePageContent['references'] = {}

    for (const reference of referencesIn(body)) {
      const { kind, target } = reference
      const key = referenceAddress({ kind, target, artboard: null })

      if (kind === 'artefact') {
        const artefact = artefacts.find((each) => each.id === target)
        const open = artefact && (await this.openArtefact(site, target))
        found[key] = {
          title: artefact?.title ?? '',
          artefact: open ? summary(open) : null,
          url: artefact?.isPublic && artefact.address ? this.addresses.urlOf(artefact.address) : null,
        }
      } else {
        const page = pages.find((each) => each.id === target)
        const isInside = inside.some((each) => each.id === target)
        found[key] = {
          title: page?.title ?? '',
          artefact: null,
          url: isInside
            ? `/${target}`
            : page?.isPublic && page.address
              ? this.addresses.urlOf(page.address)
              : null,
        }
      }
    }

    return found
  }
}

function referencesIn(body: string) {
  const addresses = new Set<string>()

  parseMarkdown(body).descendants((node) => {
    if (node.type.name === 'embed') {
      addresses.add(`${String(node.attrs['kind'])}:${String(node.attrs['target'])}`)
    }

    node.marks
      .filter((mark) => mark.type.name === 'link')
      .forEach((mark) => addresses.add(String(mark.attrs['href'])))
  })

  return [...addresses].map(parseReference).filter((reference) => reference !== undefined)
}
