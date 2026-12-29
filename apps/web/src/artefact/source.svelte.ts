import { api, ApiError, messageOf } from '../lib/api'
import { PENDING_DELAY_MS, SAVE_DELAY_MS } from '../lib/constants'
import { live } from '../lib/live.svelte'
import { notices } from '../lib/notices.svelte'
import type { Artefact, ArtefactKind, ArtefactVersion, Saved } from '../lib/wire'
import { type Format, FORMATS } from './formats'

type Status = 'saved' | 'unsaved' | 'saving' | 'failed'
type Theirs = { version: ArtefactVersion; value: unknown }

export type Source = {
  readonly kind: ArtefactKind
  readonly isReadOnly: boolean
  readonly value: unknown
  readonly version: number | undefined
  view(path: string): string
  edit(value: unknown): void
}

export class StoredSource implements Source {
  readonly isReadOnly = true
  readonly version: number | undefined
  value = $state.raw<unknown>()
  error = $state<string>()

  constructor(
    readonly kind: ArtefactKind,
    private readonly root: string,
    version?: number,
  ) {
    this.version = version
    void this.load()
  }

  view(path: string): string {
    return `${this.root}/${path}`
  }

  edit(): void {}

  private async load(): Promise<void> {
    const format = FORMATS[this.kind]

    try {
      this.value =
        this.kind === 'file' ? null : format.parse(await api.text(this.view(`content${format.query}`)))
    } catch (error) {
      this.error = messageOf(error)
    }
  }
}

export class LiveSource implements Source {
  readonly isReadOnly = false
  readonly id: string
  readonly kind: ArtefactKind
  value = $state.raw<unknown>()
  version = $state<number>()
  status = $state<Status>('saved')
  isSlow = $state(false)
  error = $state<string>()
  theirs = $state.raw<Theirs>()

  private readonly format: Format
  private readonly path: string
  private base: unknown
  private newest: number
  private timer: ReturnType<typeof setTimeout> | undefined
  private isSaving = false
  private readonly stop: () => void

  constructor({ id, kind, latestVersion }: Artefact) {
    this.id = id
    this.kind = kind
    this.format = FORMATS[kind]
    this.path = `/api/artefacts/${id}/versions`
    this.newest = latestVersion
    this.stop = live.listen((change) => {
      if (change === 'reconnected') {
        void this.follow()
      } else if (change.type === 'artefact' && change.id === id && 'version' in change) {
        this.newest = Math.max(this.newest, change.version ?? 0)
        void this.follow()
      }
    })
    addEventListener('beforeunload', this.leave)
    void this.load()
  }

  get isDirty(): boolean {
    return this.value !== this.base && this.format.serialise(this.value) !== this.format.serialise(this.base)
  }

  view(path: string): string {
    return `${this.path}/${this.version}/${path}`
  }

  edit(value: unknown): void {
    this.value = value
    this.status = 'unsaved'
    clearTimeout(this.timer)

    if (!this.theirs) {
      this.timer = setTimeout(() => void this.save(), SAVE_DELAY_MS)
    }
  }

  load = async (): Promise<void> => {
    try {
      const version = this.newest
      this.value = this.base = await this.read(version)
      this.version = version
      this.error = undefined
      await this.follow()
    } catch (error) {
      this.error = messageOf(error)
    }
  }

  save = async (): Promise<void> => {
    clearTimeout(this.timer)

    if (this.isSaving || this.theirs || this.version === undefined) {
      return
    }

    if (!this.isDirty) {
      this.status = 'saved'

      return
    }

    const sent = this.value
    const slow = setTimeout(() => (this.isSlow = true), PENDING_DELAY_MS)
    this.isSaving = true
    this.status = 'saving'

    try {
      const body = new Blob([this.format.serialise(sent)])
      const saved = await api.post<Saved>(`${this.path}?base=${this.version}`, body)
      this.base = sent

      if (saved.outcome === 'saved') {
        this.newest = Math.max(this.newest, saved.artefact.latestVersion)
        this.version = this.format.merge ? this.version : saved.artefact.latestVersion
      }

      this.status = this.isDirty ? 'unsaved' : 'saved'
    } catch (error) {
      if (error instanceof ApiError && error.code === 'changed_since') {
        this.newest = Math.max(this.newest, this.version + 1)
      } else {
        this.status = 'failed'
        notices.fail(`Your change was not saved. ${messageOf(error)}`, () => void this.save())
      }
    } finally {
      clearTimeout(slow)
      this.isSaving = false
      this.isSlow = false
    }

    await this.follow()

    if (this.status === 'unsaved' && !this.theirs) {
      this.edit(this.value)
    }
  }

  async keepMine(): Promise<void> {
    if (this.theirs) {
      this.base = this.theirs.value
      this.version = this.theirs.version.version
      this.theirs = undefined
      await this.save()
    }
  }

  async keepCopy({ title, collectionId }: Artefact): Promise<Artefact | undefined> {
    const query = new URLSearchParams({ title: `${title.slice(0, 195)} copy`, kind: this.kind })

    if (collectionId) {
      query.set('collectionId', collectionId)
    }

    try {
      const body = new Blob([this.format.serialise(this.value)])
      const copy = await api.post<Artefact>(`/api/artefacts/upload?${query}`, body)
      this.discard()

      return copy
    } catch (error) {
      notices.fail(`The copy was not saved. ${messageOf(error)}`)

      return undefined
    }
  }

  discard(): void {
    if (this.theirs) {
      this.value = this.base = this.theirs.value
      this.version = this.theirs.version.version
      this.theirs = undefined
      this.status = 'saved'
    }
  }

  close(): void {
    this.stop()
    removeEventListener('beforeunload', this.leave)
    void this.save()
  }

  private leave = (event: BeforeUnloadEvent): void => {
    if (this.status !== 'saved') {
      event.preventDefault()
      void this.save()
    }
  }

  private async read(version: number): Promise<unknown> {
    return this.kind === 'file'
      ? null
      : this.format.parse(await api.text(`${this.path}/${version}/content${this.format.query}`))
  }

  private async follow(): Promise<void> {
    const { newest } = this

    if (
      this.isSaving ||
      this.version === undefined ||
      newest <= (this.theirs?.version.version ?? this.version)
    ) {
      return
    }

    try {
      const value = await this.read(newest)

      if (this.isSaving || newest < this.newest) {
        return
      }

      if (this.format.merge) {
        this.value = this.isDirty ? this.format.merge(this.base, this.value, value) : value
        this.base = value
        this.version = newest

        if (this.isDirty) {
          this.edit(this.value)
        }
      } else if (this.isDirty) {
        const versions = await api.get<ArtefactVersion[]>(this.path)
        const version = versions.find((each) => each.version === newest)
        clearTimeout(this.timer)
        this.theirs = version && { version, value }
      } else {
        this.value = this.base = value
        this.version = newest
      }
    } catch (error) {
      notices.fail(`The newest version was not loaded. ${messageOf(error)}`, () => void this.follow())
    }
  }
}
