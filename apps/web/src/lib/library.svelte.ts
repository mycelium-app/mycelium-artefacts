import { api, messageOf } from './api'
import { live } from './live.svelte'
import { Optimistic } from './optimistic.svelte'
import type {
  AccessRequest,
  Artefact,
  Change,
  Collection,
  Connection,
  Group,
  PageSummary,
  Settings,
} from './wire'

type Part = keyof Stored

type Stored = {
  artefacts?: Artefact[]
  pages?: PageSummary[]
  collections?: Collection[]
  groups?: Group[]
  connections?: Connection[]
  requests?: AccessRequest[]
  settings?: Settings
}

const ADDRESSES: Record<Part, string> = {
  artefacts: '/api/artefacts',
  pages: '/api/pages',
  collections: '/api/collections',
  groups: '/api/groups',
  connections: '/api/connections',
  requests: '/api/access-requests',
  settings: '/api/settings',
}
const PARTS = Object.keys(ADDRESSES) as Part[]
const TOUCHED: Partial<Record<Change['type'], Part[]>> = {
  artefact: ['artefacts'],
  page: ['pages'],
  collection: PARTS,
  access: ['artefacts', 'pages', 'collections'],
  stars: ['artefacts', 'pages', 'collections'],
  groups: PARTS,
  connections: ['connections'],
  requests: ['requests'],
  settings: ['settings'],
}

class Library {
  person = $state.raw<{ name: string }>()
  error = $state<string>()
  readonly changes = new Optimistic()

  private stored = $state.raw<Stored>({})
  private readonly reading = new Map<Part, { isStale: boolean; done: Promise<void> }>()

  readonly artefacts = $derived(this.stored.artefacts && this.changes.view(this.stored.artefacts))
  readonly pages = $derived(this.stored.pages && this.changes.view(this.stored.pages))
  readonly collections = $derived(this.stored.collections && this.changes.view(this.stored.collections))
  readonly groups = $derived(this.stored.groups && this.changes.view(this.stored.groups))
  readonly connections = $derived(this.stored.connections && this.changes.view(this.stored.connections))
  readonly requests = $derived(this.stored.requests && this.changes.view(this.stored.requests))
  readonly settings = $derived(
    this.stored.settings && this.changes.view([{ ...this.stored.settings, id: 'settings' }])[0],
  )
  readonly isLoaded = $derived(PARTS.every((part) => this.stored[part] !== undefined))

  async start(): Promise<void> {
    this.error = undefined

    try {
      this.person = await api.get<{ name: string }>('/api/auth/me')
      await this.refresh(PARTS)
      live.start()
      live.listen((change) => {
        const parts = change === 'reconnected' ? PARTS : TOUCHED[change.type]

        if (parts) {
          this.refresh(parts).catch(() => undefined)
        }
      })
    } catch (error) {
      this.error = messageOf(error)
    }
  }

  async refresh(parts: Part[]): Promise<void> {
    await Promise.all(parts.map((part) => this.read(part)))
  }

  artefact(id: string): Artefact | undefined {
    return this.artefacts?.find((artefact) => artefact.id === id)
  }

  page(id: string): PageSummary | undefined {
    return this.pages?.find((page) => page.id === id)
  }

  collection(id: string | null): Collection | undefined {
    return this.collections?.find((collection) => collection.id === id)
  }

  group(id: string): Group | undefined {
    return this.groups?.find((group) => group.id === id)
  }

  pagesIn(collectionId: string, parentId: string | null): PageSummary[] {
    return (this.pages ?? []).filter(
      (page) => page.collectionId === collectionId && page.parentId === parentId,
    )
  }

  placeOf(artefact: Artefact): string {
    const [groupId = ''] = artefact.groupIds

    return this.collection(artefact.collectionId)?.name ?? this.group(groupId)?.name ?? ''
  }

  private read(part: Part): Promise<void> {
    const running = this.reading.get(part)

    if (running) {
      running.isStale = true

      return running.done
    }

    const reading = { isStale: true, done: Promise.resolve() }
    reading.done = this.readUntilFresh(part, reading)
    this.reading.set(part, reading)

    return reading.done
  }

  private async readUntilFresh(part: Part, reading: { isStale: boolean }): Promise<void> {
    try {
      while (reading.isStale) {
        reading.isStale = false
        const items = await api.get(ADDRESSES[part])
        this.stored = { ...this.stored, [part]: items }
      }
    } finally {
      this.reading.delete(part)
    }
  }
}

export const library = new Library()
