import type { DesignPage } from '@artefacts/server/artefacts/design-merge'

import { boundsOf, type Handle, type Item, itemsIn } from './doc'
import type { Bounds, Point } from './viewport'

const LEAST_TARGET = 14
const LEAST_FOR_ALL_HANDLES = 48
const LEAST_FOR_CORNERS = 20

export function handlesFor({ w, h }: Bounds, zoom: number): Handle[] {
  const smallest = Math.min(w, h) * zoom

  if (smallest >= LEAST_FOR_ALL_HANDLES) {
    return ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
  }

  return smallest >= LEAST_FOR_CORNERS ? ['nw', 'ne', 'se', 'sw'] : []
}

function toSegment(point: Point, [ax, ay]: [number, number], [bx, by]: [number, number]): number {
  const [dx, dy] = [bx - ax, by - ay]
  const length = dx * dx + dy * dy
  const share =
    length === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - ax) * dx + (point.y - ay) * dy) / length))

  return Math.hypot(point.x - (ax + share * dx), point.y - (ay + share * dy))
}

function distanceTo(item: Item, point: Point): number {
  if (item.type === 'path') {
    const lines = item.points.map((next, index) => toSegment(point, item.points[index - 1] ?? next, next))

    return Math.max(0, Math.min(...lines) - item.width / 2)
  }

  const { x, y, w, h } = boundsOf(item)

  return Math.hypot(Math.max(x - point.x, 0, point.x - x - w), Math.max(y - point.y, 0, point.y - y - h))
}

function reachOf(item: Item, zoom: number): number {
  const { w, h } = boundsOf(item)
  const size = item.type === 'path' ? item.width : Math.min(w, h)

  return Math.max(0, LEAST_TARGET / zoom - size) / 2
}

export function itemAt(page: DesignPage, point: Point, zoom: number): Item | undefined {
  const topFirst = itemsIn(page).toReversed()
  const near = topFirst
    .filter((item) => item.type !== 'artboard')
    .map((item) => ({ item, distance: distanceTo(item, point) }))
    .filter(({ item, distance }) => distance <= reachOf(item, zoom))
    .toSorted((a, b) => a.distance - b.distance)

  return near[0]?.item ?? topFirst.find((item) => item.type === 'artboard' && distanceTo(item, point) === 0)
}
