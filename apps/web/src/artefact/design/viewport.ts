export type Point = { x: number; y: number }
export type Size = { w: number; h: number }
export type Bounds = Point & Size
export type Viewport = Point & { zoom: number }

const LEAST_ZOOM = 0.05
const MOST_ZOOM = 8

export const ZOOM_STEP = 1.25

export function toWorld({ x, y, zoom }: Viewport, point: Point): Point {
  return { x: (point.x - x) / zoom, y: (point.y - y) / zoom }
}

export function toScreen({ x, y, zoom }: Viewport, point: Point): Point {
  return { x: point.x * zoom + x, y: point.y * zoom + y }
}

export function zoomAt(viewport: Viewport, anchor: Point, factor: number): Viewport {
  const zoom = Math.min(MOST_ZOOM, Math.max(LEAST_ZOOM, viewport.zoom * factor))
  const world = toWorld(viewport, anchor)

  return { zoom, x: anchor.x - world.x * zoom, y: anchor.y - world.y * zoom }
}

export function panBy(viewport: Viewport, dx: number, dy: number): Viewport {
  return { ...viewport, x: viewport.x + dx, y: viewport.y + dy }
}

export function around(all: Bounds[]): Bounds | undefined {
  if (all.length === 0) {
    return undefined
  }

  const x = Math.min(...all.map((each) => each.x))
  const y = Math.min(...all.map((each) => each.y))

  return {
    x,
    y,
    w: Math.max(...all.map((each) => each.x + each.w)) - x,
    h: Math.max(...all.map((each) => each.y + each.h)) - y,
  }
}

export function fitted(bounds: Bounds | undefined, size: Size, margin: { x: number; y: number }): Viewport {
  if (!bounds || bounds.w <= 0 || bounds.h <= 0) {
    return { x: size.w / 2, y: size.h / 2, zoom: 1 }
  }

  const zoom = Math.max(
    LEAST_ZOOM,
    Math.min((size.w - margin.x * 2) / bounds.w, (size.h - margin.y * 2) / bounds.h, 1),
  )

  return {
    zoom,
    x: (size.w - bounds.w * zoom) / 2 - bounds.x * zoom,
    y: (size.h - bounds.h * zoom) / 2 - bounds.y * zoom,
  }
}
