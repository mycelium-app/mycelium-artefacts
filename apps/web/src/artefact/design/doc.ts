import {
  type Design,
  type DesignPage,
  type Item as StoredItem,
  itemsOf,
  nextId,
} from '@artefacts/server/artefacts/design-merge'

import type { Bounds, Point } from './viewport'

type Box = { id: string } & Bounds

export type Artboard = Box & { type: 'artboard'; name: string; html_sha256?: string; html?: string }
export type Shape = Box & { type: 'rect' | 'ellipse'; fill: string; stroke: string | null; radius: number }
export type TextItem = Omit<Box, 'h'> & { type: 'text'; text: string; size: number; color: string }
export type Note = Box & { type: 'note'; text: string }
export type Path = { id: string; type: 'path'; points: [number, number][]; color: string; width: number }
export type Item = Artboard | Shape | TextItem | Note | Path
export type ItemType = Item['type']
export type Handle = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw'
export type Alignment = 'left' | 'centre' | 'right'

const SMALLEST = 8
const COPY_OFFSET = 24
const TEXT_LINE = 1.4
const BLANK = '<!doctype html><meta charset="utf-8"><body style="margin:0;font-family:system-ui,sans-serif">'
const PREFIXES: Record<ItemType, string> = {
  artboard: 'a',
  rect: 's',
  ellipse: 's',
  text: 't',
  note: 'n',
  path: 'd',
}

export const SIZES: Record<Exclude<ItemType, 'path'>, { w: number; h: number }> = {
  artboard: { w: 800, h: 600 },
  rect: { w: 120, h: 80 },
  ellipse: { w: 120, h: 120 },
  text: { w: 200, h: 24 },
  note: { w: 240, h: 120 },
}

export const itemsIn = (page: DesignPage) => page.items as unknown as Item[]
export const isArtboard = (item: Item): item is Artboard => item.type === 'artboard'

export function findItem(design: Design, id: string | null | undefined): Item | undefined {
  return itemsOf(design).find((item) => item.id === id) as unknown as Item | undefined
}

export function pageOf(design: Design, id: string): DesignPage | undefined {
  return design.pages.find((page) => page.items.some((item) => item.id === id))
}

export function boundsOf(item: Item): Bounds {
  if (item.type === 'path') {
    const xs = item.points.map(([x]) => x)
    const ys = item.points.map(([, y]) => y)
    const [x, y] = [Math.min(...xs), Math.min(...ys)]

    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
  }

  const h =
    item.type === 'text'
      ? Math.ceil(item.size * TEXT_LINE * Math.max(1, item.text.split('\n').length))
      : item.h

  return { x: item.x, y: item.y, w: item.w, h }
}

export function inReadingOrder(page: DesignPage): Artboard[] {
  return itemsIn(page)
    .filter(isArtboard)
    .toSorted((a, b) => a.y - b.y || a.x - b.x)
}

export function labelOf(item: Item): string {
  if (item.type === 'artboard') {
    return item.name || item.id
  }

  if (item.type === 'text' || item.type === 'note') {
    return item.text || (item.type === 'note' ? 'Empty note' : 'Empty text')
  }

  return { rect: 'Rectangle', ellipse: 'Ellipse', path: 'Drawing' }[item.type]
}

function mapItems(design: Design, change: (item: Item) => Item): Design {
  return {
    ...design,
    pages: design.pages.map((page) => ({
      ...page,
      items: itemsIn(page).map(change) as unknown as StoredItem[],
    })),
  }
}

function updatePage(design: Design, id: string, change: (page: DesignPage) => DesignPage): Design {
  return { ...design, pages: design.pages.map((page) => (page.id === id ? change(page) : page)) }
}

export function newItem(design: Design, type: ItemType, bounds: Bounds): Item {
  const id = nextId(design, PREFIXES[type])
  const [x, y, w, h] = [bounds.x, bounds.y, bounds.w, bounds.h].map(Math.round) as [
    number,
    number,
    number,
    number,
  ]

  switch (type) {
    case 'artboard': {
      const count = itemsOf(design).filter((item) => item.type === 'artboard').length

      return { id, type, name: `Artboard ${count + 1}`, x, y, w, h, html: BLANK }
    }

    case 'text':
      return { id, type, x, y, w, text: 'Text', size: 16, color: '#ecedf0' }
    case 'note':
      return { id, type, x, y, w, h, text: '' }
    case 'path':
      return { id, type, points: [[x, y]], color: '#ecedf0', width: 2 }
    default:
      return { id, type, x, y, w, h, fill: '#8ed8ac', stroke: null, radius: 0 }
  }
}

export function addItem(design: Design, pageId: string, item: Item): Design {
  return updatePage(design, pageId, (page) => ({ ...page, items: [...page.items, item] }))
}

export function addPage(design: Design): { design: Design; id: string } {
  const id = nextId(design, 'p')
  const page = { id, name: `Page ${design.pages.length + 1}`, items: [] }

  return { design: { ...design, pages: [...design.pages, page] }, id }
}

export function patchPage(design: Design, id: string, name: string): Design {
  return updatePage(design, id, (page) => ({ ...page, name }))
}

export function patchItem(design: Design, id: string, patch: Partial<Item>): Design {
  return mapItems(design, (item) => (item.id === id ? ({ ...item, ...patch } as Item) : item))
}

function moved(item: Item, dx: number, dy: number): Item {
  return item.type === 'path'
    ? { ...item, points: item.points.map(([x, y]) => [Math.round(x + dx), Math.round(y + dy)]) }
    : { ...item, x: Math.round(item.x + dx), y: Math.round(item.y + dy) }
}

export function moveItem(design: Design, id: string, dx: number, dy: number): Design {
  return mapItems(design, (item) => (item.id === id ? moved(item, dx, dy) : item))
}

export function resizeItem(design: Design, id: string, handle: Handle, dx: number, dy: number): Design {
  const item = findItem(design, id)

  if (!item || item.type === 'path') {
    return design
  }

  const before = boundsOf(item)
  const right = before.x + before.w
  const bottom = before.y + before.h
  const w = Math.round(
    Math.max(SMALLEST, before.w + (handle.includes('e') ? dx : handle.includes('w') ? -dx : 0)),
  )
  const h = Math.round(
    Math.max(SMALLEST, before.h + (handle.includes('s') ? dy : handle.includes('n') ? -dy : 0)),
  )
  const x = handle.includes('w') ? right - w : before.x
  const y = handle.includes('n') ? bottom - h : before.y

  return patchItem(design, id, item.type === 'text' ? { x, y, w } : { x, y, w, h })
}

export function duplicateItem(design: Design, id: string): { design: Design; id: string } | undefined {
  const item = findItem(design, id)
  const page = pageOf(design, id)

  if (!item || !page) {
    return undefined
  }

  const copy = { ...moved(item, COPY_OFFSET, COPY_OFFSET), id: nextId(design, PREFIXES[item.type]) }

  if (copy.type === 'artboard') {
    copy.name = `${copy.name} copy`
  }

  return { design: addItem(design, page.id, copy), id: copy.id }
}

export function stackItem(design: Design, id: string, to: 'front' | 'back'): Design {
  const page = pageOf(design, id)

  if (!page) {
    return design
  }

  const item = page.items.filter((each) => each.id === id)
  const others = page.items.filter((each) => each.id !== id)

  return updatePage(design, page.id, (each) => ({
    ...each,
    items: to === 'front' ? [...others, ...item] : [...item, ...others],
  }))
}

export function artboardAround(design: Design, id: string): Artboard | undefined {
  const item = findItem(design, id)
  const page = pageOf(design, id)

  if (!item || !page || item.type === 'artboard') {
    return undefined
  }

  const { x, y, w, h } = boundsOf(item)
  const centre = { x: x + w / 2, y: y + h / 2 }

  return itemsIn(page)
    .filter(isArtboard)
    .find((each) => contains(each, centre))
}

export function alignItem(design: Design, id: string, alignment: Alignment): Design {
  const item = findItem(design, id)
  const around = artboardAround(design, id)

  if (!item || !around || item.type === 'path') {
    return design
  }

  const share = { left: 0, centre: 0.5, right: 1 }[alignment]

  return patchItem(design, id, { x: Math.round(around.x + (around.w - boundsOf(item).w) * share) })
}

export function removeItem(design: Design, id: string): Design {
  return {
    ...design,
    pages: design.pages.map((page) => ({ ...page, items: page.items.filter((item) => item.id !== id) })),
  }
}

export function contains({ x, y, w, h }: Bounds, point: Point): boolean {
  return point.x >= x && point.x <= x + w && point.y >= y && point.y <= y + h
}

export function simplified(points: [number, number][], least: number): [number, number][] {
  return points.reduce<[number, number][]>((kept, point, index) => {
    const last = kept.at(-1)
    const isFar = !last || Math.hypot(point[0] - last[0], point[1] - last[1]) >= least

    return isFar || index === points.length - 1 ? [...kept, point] : kept
  }, [])
}
