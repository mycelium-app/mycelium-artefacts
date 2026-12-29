import { type Design, type DesignPage, merge } from '@artefacts/server/artefacts/design-merge'

import { phone } from '../../lib/media.svelte'
import type { Source } from '../source.svelte'
import type { Anchor, Threads } from '../threads.svelte'
import {
  addItem,
  addPage,
  type Alignment,
  alignItem,
  type Artboard,
  boundsOf,
  contains,
  duplicateItem,
  findItem,
  inReadingOrder,
  type Item,
  itemsIn,
  type ItemType,
  moveItem,
  newItem,
  pageOf,
  patchItem,
  patchPage,
  removeItem,
  SIZES,
  stackItem,
} from './doc'
import {
  around,
  type Bounds,
  fitted,
  type Point,
  toScreen,
  type Viewport,
  zoomAt,
  ZOOM_STEP,
} from './viewport'

export type Tool = 'select' | 'hand' | 'comment' | 'pen' | Exclude<ItemType, 'path'>
type Step = { before: Design; after: Design }

const MOST_STEPS = 100
const TOOL_KEYS: Record<string, Tool> = {
  v: 'select',
  h: 'hand',
  t: 'text',
  f: 'artboard',
  n: 'note',
  p: 'pen',
  r: 'rect',
  o: 'ellipse',
  c: 'comment',
}

export class DesignEditor {
  tool = $state<Tool>('select')
  viewport = $state.raw<Viewport>({ x: 0, y: 0, zoom: 1 })
  draft = $state.raw<Design>()
  selectedId = $state<string>()
  editingId = $state<string>()
  enteredId = $state<string>()
  renamingId = $state<string>()
  presenting = $state<number>()
  size = { w: 0, h: 0 }

  private pickedPage = $state<string>()
  private past = $state.raw<Step[]>([])
  private future = $state.raw<Step[]>([])
  private readonly frames = new Map<string, string>()

  readonly source: Source
  readonly threads: Threads | undefined
  readonly design = $derived.by(() => this.draft ?? (this.source.value as Design))
  readonly page = $derived.by(
    (): DesignPage =>
      this.design.pages.find(({ id }) => id === this.pickedPage) ??
      this.design.pages[0] ?? { id: 'p1', items: [] },
  )
  readonly artboards = $derived(inReadingOrder(this.page))
  readonly selected = $derived(findItem(this.design, this.selectedId))
  readonly canUndo = $derived(this.past.length > 0)
  readonly canRedo = $derived(this.future.length > 0)

  constructor(source: Source, threads: Threads | undefined) {
    this.source = source
    this.threads = threads
  }

  get isReadOnly(): boolean {
    return this.source.isReadOnly
  }

  frameOf({ id, html_sha256: sha256 }: Artboard): string | undefined {
    if (!sha256) {
      return undefined
    }

    const known = this.frames.get(sha256) ?? this.source.view(`artboards/${encodeURIComponent(id)}`)
    this.frames.set(sha256, known)

    return known
  }

  edit(after: Design): void {
    const before = this.source.value as Design

    if (!this.isReadOnly && after !== before) {
      this.past = [...this.past, { before, after }].slice(-MOST_STEPS)
      this.future = []
      this.source.edit(after)
    }
  }

  undo(): void {
    this.replay(this.past.at(-1), 'undo')
  }

  redo(): void {
    this.replay(this.future.at(-1), 'redo')
  }

  finishDraft(): void {
    const { draft } = this
    this.draft = undefined

    if (draft) {
      this.edit(draft)
    }
  }

  use(tool: Tool): void {
    if (this.isReadOnly && tool !== 'select' && tool !== 'hand') {
      return
    }

    this.tool = tool
    this.enteredId = undefined
  }

  select(id: string | undefined): void {
    this.selectedId = id
    this.enteredId = id === this.enteredId ? id : undefined
  }

  create(type: ItemType, bounds: Bounds, fields: Partial<Item> = {}): void {
    const item = { ...newItem(this.design, type, bounds), ...fields } as Item
    const hasPage = this.design.pages.length > 0
    const design = hasPage ? this.design : { ...this.design, pages: [this.page] }
    this.edit(addItem(design, this.page.id, item))
    this.selectedId = item.id
    this.editingId = type === 'text' || type === 'note' ? item.id : undefined
  }

  createAt(type: Exclude<ItemType, 'path'>, { x, y }: Point): void {
    this.create(type, { x, y, ...SIZES[type] })
  }

  patch(id: string, patch: Partial<Item>): void {
    this.edit(patchItem(this.design, id, patch))
  }

  nudge(dx: number, dy: number): void {
    if (this.selectedId) {
      this.edit(moveItem(this.design, this.selectedId, dx, dy))
    }
  }

  align(alignment: Alignment): void {
    if (this.selectedId) {
      this.edit(alignItem(this.design, this.selectedId, alignment))
    }
  }

  stack(to: 'front' | 'back'): void {
    if (this.selectedId) {
      this.edit(stackItem(this.design, this.selectedId, to))
    }
  }

  duplicate(): void {
    const copy = this.selectedId ? duplicateItem(this.design, this.selectedId) : undefined

    if (copy) {
      this.edit(copy.design)
      this.selectedId = copy.id
    }
  }

  remove(): void {
    if (this.selectedId) {
      this.edit(removeItem(this.design, this.selectedId))
      this.selectedId = undefined
    }
  }

  addPage(): void {
    const { design, id } = addPage(this.design)
    this.edit(design)
    this.showPage(id)
  }

  renamePage(name: string): void {
    this.edit(patchPage(this.design, this.page.id, name))
  }

  showPage(id: string): void {
    this.pickedPage = id
    this.selectedId = undefined
    this.fit()
  }

  show(itemId: string): void {
    const page = pageOf(this.design, itemId)

    if (page && page.id !== this.page.id) {
      this.pickedPage = page.id
    }

    this.fit(itemId)
  }

  fit(itemId?: string): void {
    const items = itemId
      ? itemsIn(this.page).filter(({ id }) => id === itemId)
      : phone.current
        ? this.artboards.slice(0, 1)
        : itemsIn(this.page)
    const margin = phone.current ? { x: 18, y: 34 } : { x: 32, y: 64 }
    this.viewport = fitted(around(items.map(boundsOf)), this.size, margin)
  }

  reveal({ page, item, x, y }: Anchor): void {
    const found = findItem(this.design, item)
    const origin = found ? boundsOf(found) : { x: 0, y: 0 }
    const place = toScreen(this.viewport, { x: origin.x + x, y: origin.y + y })
    const isShown = page === this.page.id && contains({ x: 0, y: 0, ...this.size }, place) && !phone.current

    if (found && !isShown) {
      this.show(found.id)
    }
  }

  zoomBy(factor: number): void {
    this.viewport = zoomAt(this.viewport, { x: this.size.w / 2, y: this.size.h / 2 }, factor)
  }

  present(id?: string): void {
    if (this.artboards.length > 0) {
      this.presenting = Math.max(
        0,
        this.artboards.findIndex((artboard) => artboard.id === id),
      )
    }
  }

  press(event: KeyboardEvent): boolean {
    const key = event.key.toLowerCase()
    const isModified = event.ctrlKey || event.metaKey
    const far = event.shiftKey ? 10 : 1
    const modified: Record<string, () => void> = {
      z: () => (event.shiftKey ? this.redo() : this.undo()),
      y: () => this.redo(),
      d: () => this.duplicate(),
    }
    const plain: Record<string, () => void> = {
      delete: () => this.remove(),
      backspace: () => this.remove(),
      escape: () => {
        this.select(undefined)
        this.use('select')
      },
      '0': () => this.fit(),
      '+': () => this.zoomBy(ZOOM_STEP),
      '=': () => this.zoomBy(ZOOM_STEP),
      '-': () => this.zoomBy(1 / ZOOM_STEP),
      ...(this.selectedId && {
        arrowleft: () => this.nudge(-far, 0),
        arrowright: () => this.nudge(far, 0),
        arrowup: () => this.nudge(0, -far),
        arrowdown: () => this.nudge(0, far),
      }),
    }
    const tool = TOOL_KEYS[key]
    const run = isModified
      ? modified[key]
      : event.altKey
        ? undefined
        : (plain[key] ?? (tool && (() => this.use(tool))))
    run?.()

    return Boolean(run)
  }

  private replay(step: Step | undefined, way: 'undo' | 'redo'): void {
    if (!step || this.isReadOnly) {
      return
    }

    const [from, to] = way === 'undo' ? [step.after, step.before] : [step.before, step.after]
    const now = this.source.value as Design
    this.past = way === 'undo' ? this.past.slice(0, -1) : [...this.past, step]
    this.future = way === 'undo' ? [...this.future, step] : this.future.slice(0, -1)
    this.source.edit(now === from ? to : merge(from, to, now))
  }
}
