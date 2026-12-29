import { api, messageOf } from '../lib/api'
import { notices } from '../lib/notices.svelte'
import { Optimistic } from '../lib/optimistic.svelte'
import { Resource } from '../lib/resource.svelte'
import type { Comment } from '../lib/wire'

export type Anchor = { page: string; item: string | null; x: number; y: number }
export type Thread = Comment & { replies: Comment[]; number: number | undefined }

export class Threads {
  chosen = $state<string>()
  isNew = $state(false)
  pendingAnchor = $state.raw<Anchor>()

  private readonly path: string
  private readonly stored: Resource<Comment[]>
  private readonly changes = new Optimistic()
  private drafts = 0
  private readonly saving = new Map<string, Promise<string | undefined>>()
  private sending = $state.raw<Comment[]>([])

  readonly all = $derived.by((): Thread[] => {
    const known = new Set(this.stored.value?.map(({ id }) => id))
    const comments = this.changes
      .view(this.stored.value ?? [])
      .concat(this.sending.filter(({ id }) => !known.has(id)))
    let anchored = 0

    return comments
      .filter(({ parentId }) => !parentId)
      .map((comment) => ({
        ...comment,
        replies: comments.filter(({ parentId }) => parentId === comment.id),
        number: comment.anchor && !comment.resolved ? (anchored += 1) : undefined,
      }))
  })
  readonly open = $derived(this.all.filter(({ resolved }) => !resolved))
  readonly resolved = $derived(this.all.filter(({ resolved }) => resolved))
  readonly current = $derived(
    this.isNew || this.pendingAnchor
      ? undefined
      : (this.all.find(({ id }) => id === this.chosen) ?? this.open.at(-1)),
  )

  constructor(kind: 'artefact' | 'page', id: string) {
    this.path = `/api/comments/${kind}/${id}`
    this.stored = new Resource(
      () => api.get<Comment[]>(this.path),
      (change) => change.type === 'comments' && change.id === id,
    )
    void this.stored.load()
  }

  get error(): string | undefined {
    return this.stored.error
  }

  isPending(id: string): boolean {
    return this.changes.isPending(id)
  }

  choose(id: string): void {
    this.chosen = id
    this.isNew = false
    this.pendingAnchor = undefined
  }

  startNew(anchor?: Anchor): void {
    this.isNew = true
    this.pendingAnchor = anchor
  }

  async send(body: string): Promise<boolean> {
    const parentId = this.current?.id ?? null
    const anchor = parentId ? null : (this.pendingAnchor ?? null)
    this.drafts += 1
    const draft: Comment = {
      id: `draft-${this.drafts}`,
      parentId,
      body,
      anchor,
      resolved: false,
      authorKind: 'person',
      authorName: '',
      createdAt: new Date().toISOString(),
    }
    this.sending = [...this.sending, draft]
    this.isNew = false
    this.pendingAnchor = undefined
    this.chosen = parentId ?? draft.id

    const { promise, resolve } = Promise.withResolvers<string | undefined>()
    this.saving.set(draft.id, promise)

    try {
      const saved = await api.post<Comment>(this.path, {
        body,
        parentId: parentId && (await this.savedId(parentId)),
        anchor,
      })
      await this.stored.load()
      this.chosen = this.chosen === draft.id ? saved.id : this.chosen
      this.sending = this.sending.map((each) =>
        each.parentId === draft.id ? { ...each, parentId: saved.id } : each,
      )
      resolve(saved.id)

      return true
    } catch (error) {
      resolve(undefined)
      notices.fail(`The comment was not sent. ${messageOf(error)}`, () => void this.send(body))

      return false
    } finally {
      this.sending = this.sending.filter(({ id }) => id !== draft.id)
    }
  }

  setResolved({ id }: Comment, resolved: boolean): void {
    void this.changes.run({
      ids: [id],
      patch: { resolved },
      send: async () => api.patch(`${this.path}/${await this.savedId(id)}`, { resolved }),
      keep: () => this.stored.load(),
      failure: resolved ? 'The comment was not resolved.' : 'The comment was not opened again.',
    })
  }

  private async savedId(id: string): Promise<string> {
    const saving = this.saving.get(id)
    const saved = saving ? await saving : id

    if (!saved) {
      throw new Error('The comment it belongs to was not sent.')
    }

    return saved
  }
}
