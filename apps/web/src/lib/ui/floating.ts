import type { Attachment } from 'svelte/attachments'

const EDGE = 8
const GAP = 5

export type Align = 'start' | 'end' | 'stretch'
export type Side = 'above' | 'below'
export type Anchor = () => { left: number; right: number; top: number; bottom: number; width: number }

function place(surface: HTMLElement, anchor: Anchor, align: Align, side: Side): void {
  const box = anchor()

  if (align === 'stretch') {
    surface.style.minWidth = `${box.width}px`
  }

  surface.style.removeProperty('max-height')

  const { width, height } = surface.getBoundingClientRect()
  const roomBelow = innerHeight - EDGE - GAP - box.bottom
  const roomAbove = box.top - GAP - EDGE
  const [room, otherRoom] = side === 'above' ? [roomAbove, roomBelow] : [roomBelow, roomAbove]
  const isTurned = height > room && otherRoom > room
  const opensUp = (side === 'above') !== isTurned
  const most = Math.max(0, isTurned ? otherRoom : room)
  const left = align === 'end' ? box.right - width : box.left

  surface.style.left = `${Math.max(EDGE, Math.min(left, innerWidth - EDGE - width))}px`
  surface.style.top = `${opensUp ? box.top - GAP - Math.min(height, most) : box.bottom + GAP}px`
  surface.style.maxHeight = `${most}px`
}

export function floating(anchor: Anchor, align: Align, side: Side = 'below'): Attachment<HTMLElement> {
  return (surface) => {
    const replace = (event?: Event) => {
      if (!(event?.target instanceof Node && surface.contains(event.target))) {
        place(surface, anchor, align, side)
      }
    }
    const resized = new ResizeObserver(() => place(surface, anchor, align, side))

    surface.popover = 'manual'
    surface.showPopover()
    place(surface, anchor, align, side)
    resized.observe(surface)
    addEventListener('scroll', replace, true)
    addEventListener('resize', replace)

    return () => {
      resized.disconnect()
      removeEventListener('scroll', replace, true)
      removeEventListener('resize', replace)
    }
  }
}

export const aboveKeyboard: Attachment<HTMLElement> = (surface) => {
  const viewport = visualViewport

  const follow = () => {
    const shownEnd = viewport ? viewport.offsetTop + viewport.height : innerHeight
    surface.style.inset = `auto 0 ${Math.max(0, innerHeight - shownEnd)}px`
  }

  surface.popover = 'manual'
  surface.showPopover()
  follow()
  viewport?.addEventListener('resize', follow)
  viewport?.addEventListener('scroll', follow)

  return () => {
    viewport?.removeEventListener('resize', follow)
    viewport?.removeEventListener('scroll', follow)
  }
}
