import { api, messageOf } from './api'
import { library } from './library.svelte'
import { notices } from './notices.svelte'
import { router } from './router.svelte'
import type {
  Artefact,
  ArtefactKind,
  Collection,
  Decision,
  Page,
  Settings,
  TargetKind,
  VersionRule,
} from './wire'

type Starred = { id: string; isStarred: boolean }
type Place = { collectionId: string; parentId: string | null }

const LISTS = { artefact: 'artefacts', page: 'pages', collection: 'collections' } as const

export const addressOf = {
  artefact: (id: string) => `/artefacts/${id}`,
  page: (id: string) => `/pages/${id}`,
  collection: (id: string) => `/collections/${id}`,
}

async function attempt(failure: string, work: () => Promise<void>): Promise<void> {
  try {
    await work()
  } catch (error) {
    notices.fail(`${failure} ${messageOf(error)}`, () => void attempt(failure, work))
  }
}

export function setStar(kind: TargetKind, { id, isStarred }: Starred): void {
  const path = `/api/stars/${kind}/${id}`

  void library.changes.run({
    ids: [id],
    patch: { isStarred: !isStarred },
    send: () => (isStarred ? api.delete(path) : api.put(path, {})),
    keep: () => library.refresh([LISTS[kind]]),
    failure: 'The star was not saved.',
  })
}

export function createPage(place: Place, title?: string): Promise<void> {
  return attempt('The page was not created.', async () => {
    const page = await api.post<Page>('/api/pages', { ...place, title })
    await library.refresh(['pages'])
    router.go(addressOf.page(page.id))
  })
}

export function createArtefact(kind: ArtefactKind, collectionId: string | null = null): Promise<void> {
  return attempt('The artefact was not created.', async () => {
    const artefact = await api.post<Artefact>('/api/artefacts', { kind, title: 'Untitled', collectionId })
    await library.refresh(['artefacts'])
    router.go(addressOf.artefact(artefact.id))
  })
}

export function setDesignSystem(id: string, designSystemId: string | null): void {
  void library.changes.run({
    ids: [id],
    patch: { designSystemId },
    send: () => api.patch(`/api/artefacts/${id}`, { designSystemId }),
    keep: () => library.refresh(['artefacts']),
    failure: 'The design system was not changed.',
  })
}

export function uploadFile(file: File, collectionId: string | null = null): Promise<void> {
  const query = new URLSearchParams({ title: file.name, mediaType: file.type || 'application/octet-stream' })

  if (collectionId) {
    query.set('collectionId', collectionId)
  }

  return attempt(`${file.name} was not uploaded.`, async () => {
    const artefact = await api.post<Artefact>(`/api/artefacts/upload?${query}`, file)
    await library.refresh(['artefacts'])
    router.go(addressOf.artefact(artefact.id))
  })
}

export function chooseFile(collectionId: string | null = null): void {
  const input = document.createElement('input')
  input.type = 'file'
  input.addEventListener('change', () => {
    const [file] = input.files ?? []

    if (file) {
      void uploadFile(file, collectionId)
    }
  })
  input.click()
}

export function saveCollection(id: string | undefined, fields: Partial<Collection>): Promise<void> {
  if (!id) {
    return attempt('The collection was not created.', async () => {
      const collection = await api.post<Collection>('/api/collections', fields)
      await library.refresh(['collections'])
      router.go(addressOf.collection(collection.id))
    })
  }

  return library.changes
    .run({
      ids: [id],
      patch: fields,
      send: () => api.patch(`/api/collections/${id}`, fields),
      keep: () => library.refresh(['collections']),
      failure: 'The collection was not saved.',
    })
    .then(() => undefined)
}

export function rename(kind: 'artefact' | 'page', id: string, title: string): void {
  void library.changes.run({
    ids: [id],
    patch: { title },
    send: () => api.patch(`/api/${LISTS[kind]}/${id}`, { title }),
    keep: () => library.refresh([LISTS[kind]]),
    failure: 'The title was not saved.',
  })
}

export function movePage(id: string, place: Place): void {
  void library.changes.run({
    ids: [id],
    patch: place,
    send: () => api.patch(`/api/pages/${id}`, { place }),
    keep: () => library.refresh(['pages']),
    failure: 'The page was not moved.',
  })
}

export function moveArtefact(id: string, collectionId: string | null): void {
  void library.changes.run({
    ids: [id],
    patch: { collectionId },
    send: () => api.patch(`/api/artefacts/${id}`, { collectionId }),
    keep: () => library.refresh(['artefacts']),
    failure: 'The artefact was not moved.',
  })
}

export function remove(kind: TargetKind, id: string, leaveTo: string): void {
  router.go(leaveTo, { replace: true })
  void library.changes.run({
    ids: [id],
    hide: true,
    send: () => api.delete(`/api/${LISTS[kind]}/${id}`),
    keep: () => library.refresh(['artefacts', 'pages', 'collections']),
    failure: `The ${kind} was not deleted.`,
  })
}

export function saveSettings(change: Partial<Pick<Settings, 'appearance' | 'designSystemId'>>): void {
  void library.changes.run({
    ids: ['settings'],
    patch: change,
    send: () => api.patch('/api/settings', change),
    keep: () => library.refresh(['settings']),
    failure: 'The setting was not saved.',
  })
}

export function saveGeneralVersionsToKeep(rule: VersionRule, isConfirmed = false): void {
  void library.changes.run({
    ids: ['settings'],
    patch: { versionsToKeep: rule },
    send: () => api.put('/api/settings/versions-to-keep', { rule, confirmed: isConfirmed }),
    keep: () => library.refresh(['settings']),
    failure: 'The rule was not saved.',
  })
}

export function saveOwnVersionsToKeep(
  kind: 'artefact' | 'page',
  id: string,
  rule: VersionRule | null,
  isConfirmed = false,
): void {
  void library.changes.run({
    ids: [id],
    patch: { versionsToKeep: rule },
    send: () => api.put(`/api/${LISTS[kind]}/${id}/versions-to-keep`, { rule, confirmed: isConfirmed }),
    keep: () => library.refresh([LISTS[kind]]),
    failure: 'The rule was not saved.',
  })
}

export function removeGroup(id: string, moveTo: string | undefined): void {
  void library.changes.run({
    ids: [id],
    hide: true,
    send: () => api.delete(`/api/groups/${id}${moveTo ? `?moveTo=${moveTo}` : ''}`),
    keep: () => library.refresh(['groups', 'artefacts', 'pages', 'collections', 'connections']),
    failure: 'The group was not removed.',
  })
}

export function disconnect(id: string): void {
  void library.changes.run({
    ids: [id],
    hide: true,
    send: () => api.delete(`/api/connections/${id}`),
    keep: () => library.refresh(['connections']),
    failure: 'The app was not disconnected.',
  })
}

export function decideRequest({ id }: { id: string }, decision: Decision): void {
  void library.changes.run({
    ids: [id],
    hide: true,
    send: () => api.post(`/api/access-requests/${id}/decision`, decision),
    keep: () => library.refresh(['requests', 'artefacts', 'collections']),
    failure: 'The request was not answered.',
  })
}

export async function copyText(text: string, said = 'Link copied.'): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    notices.say(said)
  } catch {
    notices.fail(`It was not copied. Copy it from here: ${text}`)
  }
}

export function downloadPage({ id, title }: { id: string; title: string }): Promise<void> {
  return attempt('The page was not downloaded.', async () => {
    const { body } = await api.get<Page>(`/api/pages/${id}`)
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([body], { type: 'text/markdown' }))
    link.download = `${title.replace(/[/\\:]/g, '-')}.md`
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  })
}
