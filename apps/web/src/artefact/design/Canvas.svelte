<script lang="ts">
  import { untrack } from 'svelte'

  import CanvasItem from './CanvasItem.svelte'
  import { boundsOf, type Handle, type ItemType, itemsIn, moveItem, resizeItem, simplified } from './doc'
  import type { DesignEditor } from './editor.svelte'
  import { handlesFor, itemAt } from './hit'
  import Pins from './Pins.svelte'
  import SelectionBar from './SelectionBar.svelte'
  import { type Bounds, panBy, type Point, toWorld, zoomAt } from './viewport'

  type Shaped = Exclude<ItemType, 'path'>
  type Gesture =
    | { kind: 'pan'; last: Point }
    | { kind: 'move'; id: string; start: Point; origin: Point; isMoving: boolean }
    | { kind: 'resize'; id: string; handle: Handle; start: Point }
    | { kind: 'create'; type: Shaped; start: Point }
    | { kind: 'draw' }
    | { kind: 'pinch'; distance: number; centre: Point }

  const MOVE_THRESHOLD = 4
  const CURSORS: Record<Handle, string> = {
    nw: 'nwse-resize',
    n: 'ns-resize',
    ne: 'nesw-resize',
    e: 'ew-resize',
    se: 'nwse-resize',
    s: 'ns-resize',
    sw: 'nesw-resize',
    w: 'ew-resize',
  }

  let { editor }: { editor: DesignEditor } = $props()

  let canvas: HTMLElement
  let gesture = $state.raw<Gesture>()
  let hasSpace = $state(false)
  let ghost = $state.raw<Bounds>()
  let stroke = $state.raw<[number, number][]>([])
  const pointers = new Map<number, Point>()

  const isPanning = $derived(editor.tool === 'hand' || hasSpace)
  const outline = $derived(
    editor.selected && editor.editingId !== editor.selectedId ? boundsOf(editor.selected) : undefined,
  )
  const handles = $derived(
    outline && !editor.isReadOnly && editor.selected?.type !== 'path'
      ? handlesFor(outline, editor.viewport.zoom)
      : [],
  )
  const cursor = $derived(
    gesture?.kind === 'pan'
      ? 'grabbing'
      : isPanning
        ? 'grab'
        : gesture?.kind === 'resize'
          ? CURSORS[gesture.handle]
          : editor.tool === 'select'
            ? 'default'
            : 'crosshair',
  )

  function localPoint({ clientX, clientY }: { clientX: number; clientY: number }): Point {
    const { left, top } = canvas.getBoundingClientRect()

    return { x: clientX - left, y: clientY - top }
  }

  function between(a: Point, b: Point): Bounds {
    return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) }
  }

  function pinched(): { distance: number; centre: Point } {
    const [a = { x: 0, y: 0 }, b = a] = pointers.values()

    return {
      distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
      centre: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    }
  }

  function startComment(world: Point): void {
    const item = itemAt(editor.page, world, editor.viewport.zoom)
    const origin = item ? boundsOf(item) : { x: 0, y: 0 }
    editor.threads?.startNew({
      page: editor.page.id,
      item: item?.id ?? null,
      x: Math.round(world.x - origin.x),
      y: Math.round(world.y - origin.y),
    })
    editor.use('select')
  }

  function press(event: PointerEvent): void {
    const target = event.target as Element

    if (target.closest('button, input, textarea, [role=toolbar], [popover]')) {
      return
    }

    const local = localPoint(event)
    const world = toWorld(editor.viewport, local)
    pointers.set(event.pointerId, local)

    if (pointers.size === 2) {
      editor.draft = undefined
      ghost = undefined
      stroke = []
      gesture = { kind: 'pinch', ...pinched() }

      return
    }

    if (event.button === 1 || (event.button === 0 && isPanning)) {
      event.preventDefault()
      canvas.setPointerCapture(event.pointerId)
      gesture = { kind: 'pan', last: local }
    } else if (event.button !== 0 || editor.tool === 'hand') {
      return
    } else if (editor.tool === 'select') {
      const id = itemAt(editor.page, world, editor.viewport.zoom)?.id
      editor.select(id)

      if (id && !editor.isReadOnly) {
        gesture = { kind: 'move', id, start: world, origin: local, isMoving: false }
      } else if (!id && event.pointerType === 'touch') {
        gesture = { kind: 'pan', last: local }
      }
    } else if (editor.tool === 'comment') {
      event.preventDefault()
      startComment(world)
    } else {
      event.preventDefault()
      canvas.setPointerCapture(event.pointerId)
      gesture = editor.tool === 'pen' ? { kind: 'draw' } : { kind: 'create', type: editor.tool, start: world }
      stroke = editor.tool === 'pen' ? [[Math.round(world.x), Math.round(world.y)]] : []
    }
  }

  function move(event: PointerEvent): void {
    if (!gesture) {
      return
    }

    const local = localPoint(event)
    const world = toWorld(editor.viewport, local)

    if (gesture.kind === 'pinch') {
      pointers.set(event.pointerId, local)

      if (pointers.size === 2) {
        const next = pinched()
        const panned = panBy(
          editor.viewport,
          next.centre.x - gesture.centre.x,
          next.centre.y - gesture.centre.y,
        )
        editor.viewport = zoomAt(panned, next.centre, next.distance / gesture.distance)
        gesture = { kind: 'pinch', ...next }
      }
    } else if (gesture.kind === 'pan') {
      editor.viewport = panBy(editor.viewport, local.x - gesture.last.x, local.y - gesture.last.y)
      gesture = { kind: 'pan', last: local }
    } else if (gesture.kind === 'move') {
      const { origin, start, id, isMoving } = gesture

      if (!isMoving && Math.hypot(local.x - origin.x, local.y - origin.y) < MOVE_THRESHOLD) {
        return
      }

      if (!isMoving) {
        canvas.setPointerCapture(event.pointerId)
        gesture = { ...gesture, isMoving: true }
      }

      editor.draft = moveItem(currentDesign(), id, world.x - start.x, world.y - start.y)
    } else if (gesture.kind === 'resize') {
      const { id, handle, start } = gesture
      editor.draft = resizeItem(currentDesign(), id, handle, world.x - start.x, world.y - start.y)
    } else if (gesture.kind === 'create') {
      ghost = between(gesture.start, world)
    } else {
      stroke = [...stroke, [Math.round(world.x), Math.round(world.y)]]
    }
  }

  function currentDesign() {
    return editor.source.value as typeof editor.design
  }

  function release(event: PointerEvent): void {
    pointers.delete(event.pointerId)
    const finished = gesture

    if (finished?.kind === 'pinch' && pointers.size > 0) {
      return
    }

    gesture = undefined

    if (finished?.kind === 'move' || finished?.kind === 'resize') {
      editor.finishDraft()
    } else if (finished?.kind === 'create') {
      const bounds = ghost
      ghost = undefined
      editor.use('select')

      if (bounds && (bounds.w >= 6 || bounds.h >= 6)) {
        editor.create(finished.type, bounds)
      } else {
        editor.createAt(finished.type, finished.start)
      }
    } else if (finished?.kind === 'draw') {
      const points = simplified(stroke, 2)
      stroke = []

      if (points.length > 1) {
        editor.create('path', { x: 0, y: 0, w: 0, h: 0 }, { points })
      }
    }
  }

  function startResize(event: PointerEvent, handle: Handle): void {
    if (editor.selectedId) {
      event.stopPropagation()
      event.preventDefault()
      canvas.setPointerCapture(event.pointerId)
      const start = toWorld(editor.viewport, localPoint(event))
      gesture = { kind: 'resize', id: editor.selectedId, handle, start }
    }
  }

  function turnWheel(event: WheelEvent): void {
    event.preventDefault()

    if (event.ctrlKey || event.metaKey) {
      editor.viewport = zoomAt(editor.viewport, localPoint(event), Math.exp(-event.deltaY * 0.01))
    } else {
      const isSideways = event.shiftKey && event.deltaX === 0
      editor.viewport = isSideways
        ? panBy(editor.viewport, -event.deltaY, 0)
        : panBy(editor.viewport, -event.deltaX, -event.deltaY)
    }
  }

  const isTyping = (event: Event) =>
    event.target instanceof Element &&
    event.target.closest('input, textarea, [contenteditable], dialog, [popover]') !== null

  function pressKey(event: KeyboardEvent): void {
    if (isTyping(event) || editor.presenting !== undefined) {
      return
    }

    const isOnControl = event.target instanceof Element && event.target.closest('button, a') !== null

    if (event.code === 'Space' && !isOnControl) {
      hasSpace = true
      event.preventDefault()
    } else if (editor.press(event)) {
      event.preventDefault()
    }
  }

  function watch(element: HTMLElement): () => void {
    let isFitted = false
    const observer = new ResizeObserver(() => {
      editor.size = { w: element.clientWidth, h: element.clientHeight }

      if (!isFitted && editor.size.w > 0) {
        isFitted = true
        editor.fit()
      }
    })
    observer.observe(element)
    element.addEventListener('wheel', turnWheel, { passive: false })

    return () => {
      observer.disconnect()
      element.removeEventListener('wheel', turnWheel)
    }
  }
</script>

<svelte:window onkeydown={pressKey} onkeyup={({ code }) => (hasSpace = hasSpace && code !== 'Space')} />

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<section
  bind:this={canvas}
  aria-label="Canvas"
  style:cursor
  onpointerdown={press}
  onpointermove={move}
  onpointerup={release}
  onpointercancel={release}
  {@attach (element) => untrack(() => watch(element))}
>
  <div
    class="world"
    style:transform="translate({editor.viewport.x}px, {editor.viewport.y}px) scale({editor.viewport.zoom})"
    style:--inverse={1 / editor.viewport.zoom}
  >
    {#each itemsIn(editor.page) as item (item.id)}<CanvasItem {editor} {item} />{/each}
    {#if outline}
      <div
        class="outline"
        style:left="{outline.x}px"
        style:top="{outline.y}px"
        style:width="{outline.w}px"
        style:height="{outline.h}px"
      >
        {#each handles as handle (handle)}
          <div
            class="handle {handle}"
            role="presentation"
            style:cursor={CURSORS[handle]}
            onpointerdown={(event) => startResize(event, handle)}
          ></div>
        {/each}
      </div>
    {/if}
    {#if ghost}
      <div
        class="outline"
        style:left="{ghost.x}px"
        style:top="{ghost.y}px"
        style:width="{ghost.w}px"
        style:height="{ghost.h}px"
      ></div>
    {/if}
    {#if stroke.length > 1}
      <svg width="1" height="1" aria-hidden="true">
        <polyline points={stroke.map((point) => point.join(',')).join(' ')} />
      </svg>
    {/if}
  </div>
  <Pins {editor} />
  {#if editor.selected && !editor.isReadOnly && !editor.draft && !editor.editingId}
    <SelectionBar {editor} item={editor.selected} />
  {/if}
</section>

<style>
  section {
    flex: 1;
    min-height: 0;
    position: relative;
    overflow: hidden;
    background: var(--side);
    touch-action: none;
    user-select: none;
  }

  .world {
    position: absolute;
    transform-origin: 0 0;
  }

  .outline {
    position: absolute;
    outline: calc(2px * var(--inverse)) solid var(--acc);
    pointer-events: none;
  }

  .handle {
    position: absolute;
    width: calc(10px * var(--inverse));
    height: calc(10px * var(--inverse));
    margin: calc(-5px * var(--inverse));
    background: var(--on-acc);
    outline: calc(2px * var(--inverse)) solid var(--acc);
    pointer-events: auto;
    left: 50%;
    top: 50%;
  }

  .handle:is(.nw, .n, .ne) {
    top: 0;
  }

  .handle:is(.sw, .s, .se) {
    top: 100%;
  }

  .handle:is(.nw, .w, .sw) {
    left: 0;
  }

  .handle:is(.ne, .e, .se) {
    left: 100%;
  }

  svg {
    position: absolute;
    overflow: visible;
  }

  polyline {
    fill: none;
    stroke: var(--fg);
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
</style>
