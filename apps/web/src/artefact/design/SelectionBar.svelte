<script lang="ts">
  import { floating } from '../../lib/ui/floating'
  import Icon from '../../lib/ui/Icon.svelte'
  import { COLOURS } from '../../lib/ui/icons'
  import Menu, { type MenuItem } from '../../lib/ui/Menu.svelte'
  import Surface from '../../lib/ui/Surface.svelte'
  import TextField from '../../lib/ui/TextField.svelte'
  import { artboardAround, boundsOf, type Item } from './doc'
  import type { DesignEditor } from './editor.svelte'
  import { toScreen } from './viewport'

  let { editor, item }: { editor: DesignEditor; item: Item } = $props()

  const NAME_HEIGHT = 26
  const ROOM = 56
  const SWATCHES = [{ name: 'White', value: '#ffffff' }, ...COLOURS, { name: 'Black', value: '#17181c' }]

  let here: HTMLElement
  let colourButton = $state<HTMLButtonElement>()
  let isColouring = $state(false)
  let typed = $state('')
  let radius = $state('')
  let error = $state<string>()

  const colourField = $derived(
    item.type === 'rect' || item.type === 'ellipse'
      ? 'fill'
      : item.type === 'text' || item.type === 'path'
        ? 'color'
        : undefined,
  )
  const colour = $derived('fill' in item ? item.fill : 'color' in item ? item.color : '')
  const isInArtboard = $derived(item.type !== 'path' && artboardAround(editor.design, item.id) !== undefined)
  const items = $derived.by((): MenuItem[] => [
    ...(item.type === 'artboard'
      ? ([
          { label: 'Zoom to it', icon: 'fit', run: () => editor.fit(item.id) },
          { label: 'Present', icon: 'play', run: () => editor.present(item.id) },
          { label: 'Rename', icon: 'edit', run: () => (editor.renamingId = item.id) },
          'separator',
        ] as const)
      : []),
    { label: 'Bring to front', icon: 'arrow_up', run: () => editor.stack('front') },
    { label: 'Send to back', icon: 'arrow_down', run: () => editor.stack('back') },
    { label: 'Duplicate', icon: 'copy', hint: 'Ctrl D', run: () => editor.duplicate() },
    'separator',
    { label: 'Delete', icon: 'trash', hint: 'Del', isDanger: true, run: () => editor.remove() },
  ])

  function place() {
    const box = boundsOf(item)
    const canvas = here.parentElement!.getBoundingClientRect()
    const start = toScreen(editor.viewport, box)
    const end = toScreen(editor.viewport, { x: box.x + box.w, y: box.y + box.h })
    const above = item.type === 'artboard' ? NAME_HEIGHT : 4

    return {
      left: Math.max(canvas.left, canvas.left + start.x),
      right: Math.min(canvas.right, canvas.left + end.x),
      top: Math.max(canvas.top + ROOM, canvas.top + start.y - above),
      bottom: Math.min(canvas.bottom - ROOM, canvas.top + end.y),
      width: end.x - start.x,
    }
  }

  function openColour(): void {
    typed = colour
    radius = item.type === 'rect' ? String(item.radius) : ''
    error = undefined
    isColouring = true
  }

  function paint(value: string): void {
    if (colourField) {
      editor.patch(item.id, { [colourField]: value })
    }
  }

  function save(event: SubmitEvent): void {
    event.preventDefault()

    if (!CSS.supports('color', typed.trim())) {
      error = 'Enter a colour, such as #8ed8ac'

      return
    }

    isColouring = false
    const corner = Math.max(0, Number(radius) || 0)
    editor.patch(item.id, {
      [colourField ?? 'fill']: typed.trim(),
      ...(item.type === 'rect' && { radius: corner }),
    })
  }
</script>

<div
  bind:this={here}
  class="bar"
  role="toolbar"
  aria-label="Selection"
  {@attach floating(place, 'start', 'above')}
>
  {#if colourField}
    <button
      bind:this={colourButton}
      type="button"
      class="icon-button"
      aria-label="Colour"
      aria-haspopup="dialog"
      aria-expanded={isColouring}
      onclick={openColour}
    >
      <span class="swatch" style:background={colour}></span>
    </button>
  {/if}
  {#if isInArtboard}
    <button type="button" class="icon-button" aria-label="Align left" onclick={() => editor.align('left')}>
      <Icon name="align_left" size={17} />
    </button>
    <button
      type="button"
      class="icon-button"
      aria-label="Align centre"
      onclick={() => editor.align('centre')}
    >
      <Icon name="align_centre" size={17} />
    </button>
    <button type="button" class="icon-button" aria-label="Align right" onclick={() => editor.align('right')}>
      <Icon name="align_right" size={17} />
    </button>
  {/if}
  <Menu label="More for the selection" {items} width={210}><Icon name="more" size={17} /></Menu>
  {#if isColouring && colourButton}
    <Surface
      anchor={colourButton}
      role="dialog"
      label="Colour"
      width={236}
      onclose={() => (isColouring = false)}
    >
      <form onsubmit={save}>
        <div class="swatches" role="group" aria-label="Colours">
          {#each SWATCHES as option (option.value)}
            <button
              type="button"
              class="icon-button"
              aria-label={option.name}
              aria-pressed={option.value === colour}
              onclick={() => {
                typed = option.value
                paint(option.value)
              }}
            >
              <span class="swatch" style:background={option.value}></span>
            </button>
          {/each}
        </div>
        <TextField label="Colour" bind:value={typed} {error} spellcheck={false} />
        {#if item.type === 'rect'}<TextField label="Corner radius" bind:value={radius} suffix="px" />{/if}
        <button type="submit" class="button main">Save</button>
      </form>
    </Surface>
  {/if}
</div>

<style>
  .bar {
    position: fixed;
    inset: auto;
    margin: 0;
    border: 0;
    display: flex;
    gap: 2px;
    padding: 4px;
    background: var(--pop);
    border-radius: 10px;
    box-shadow: 0 2px 8px var(--shadow);
    overflow: visible;
  }

  .swatch {
    width: 18px;
    height: 18px;
    border-radius: 50%;
    box-shadow: 0 0 0 1px var(--mut);
  }

  form {
    display: grid;
    gap: 12px;
    padding: 8px;
  }

  .swatches {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
</style>
