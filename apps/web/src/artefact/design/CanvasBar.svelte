<script lang="ts">
  import { phone } from '../../lib/media.svelte'
  import Icon from '../../lib/ui/Icon.svelte'
  import type { IconName } from '../../lib/ui/icons'
  import Menu from '../../lib/ui/Menu.svelte'
  import Select from '../../lib/ui/Select.svelte'
  import type { DesignEditor, Tool } from './editor.svelte'
  import { ZOOM_STEP } from './viewport'

  type Button = { tool: Tool; label: string; icon: IconName; key: string }

  const LOOKING: Button[] = [
    { tool: 'select', label: 'Select', icon: 'cursor', key: 'V' },
    { tool: 'hand', label: 'Hand', icon: 'hand', key: 'H' },
  ]
  const DRAWING: Button[] = [
    { tool: 'artboard', label: 'Artboard', icon: 'frame', key: 'F' },
    { tool: 'text', label: 'Text', icon: 'text', key: 'T' },
    { tool: 'note', label: 'Note', icon: 'note', key: 'N' },
    { tool: 'pen', label: 'Pen', icon: 'edit', key: 'P' },
    { tool: 'rect', label: 'Rectangle', icon: 'rectangle', key: 'R' },
    { tool: 'ellipse', label: 'Ellipse', icon: 'ellipse', key: 'O' },
    { tool: 'comment', label: 'Comment', icon: 'comment', key: 'C' },
  ]

  let { editor }: { editor: DesignEditor } = $props()

  const tools = $derived(phone.current ? [] : editor.isReadOnly ? [] : [...LOOKING, ...DRAWING])
  const pages = $derived(
    editor.design.pages.map(({ id, name }) => ({ value: id, label: String(name ?? id) })),
  )
  const zoomTo = (zoom: number) => editor.zoomBy(zoom / editor.viewport.zoom)
</script>

{#if !phone.current || pages.length > 1}
  <div class="bar" role="toolbar" aria-label="Canvas tools">
    {#if pages.length > 1}
      <Select
        label="Page"
        look="quiet"
        value={editor.page.id}
        options={pages}
        onchange={(id) => editor.showPage(id)}
      />
    {/if}
    {#each tools as { tool, label, icon, key } (tool)}
      <button
        type="button"
        class="icon-button"
        aria-label={label}
        aria-keyshortcuts={key}
        aria-pressed={editor.tool === tool}
        title="{label} ({key})"
        onclick={() => editor.use(tool)}
      >
        <Icon name={icon} size={17} />
      </button>
    {/each}
    {#if tools.length > 0}
      <span class="gap"></span>
      <button
        type="button"
        class="icon-button"
        aria-label="Undo"
        aria-disabled={!editor.canUndo}
        title="Undo (Ctrl Z)"
        onclick={() => editor.undo()}
      >
        <Icon name="undo" size={17} />
      </button>
      <button
        type="button"
        class="icon-button"
        aria-label="Redo"
        aria-disabled={!editor.canRedo}
        title="Redo (Ctrl Shift Z)"
        onclick={() => editor.redo()}
      >
        <Icon name="redo" size={17} />
      </button>
      <span class="gap"></span>
    {/if}
    {#if !phone.current}
      <button
        type="button"
        class="icon-button"
        aria-label="Zoom out"
        onclick={() => editor.zoomBy(1 / ZOOM_STEP)}
      >
        <Icon name="minus" size={17} />
      </button>
      <Menu
        label="Zoom, {Math.round(editor.viewport.zoom * 100)}%"
        class="zoom"
        align="start"
        items={[
          { label: 'Fit', hint: '0', run: () => editor.fit() },
          ...[0.5, 1, 2].map((zoom) => ({ label: `${zoom * 100}%`, run: () => zoomTo(zoom) })),
        ]}
      >
        {Math.round(editor.viewport.zoom * 100)}%
      </Menu>
      <button type="button" class="icon-button" aria-label="Zoom in" onclick={() => editor.zoomBy(ZOOM_STEP)}>
        <Icon name="add" size={17} />
      </button>
    {/if}
  </div>
{/if}

<style>
  .bar {
    position: absolute;
    bottom: 14px;
    left: 50%;
    transform: translateX(-50%);
    max-width: calc(100% - 16px);
    overflow-x: auto;
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 4px;
    background: var(--pop);
    border-radius: 10px;
  }

  .gap {
    width: 8px;
    flex: none;
  }

  .icon-button:is(:hover, [aria-pressed='true']) {
    background: var(--pop-hover);
  }

  .icon-button[aria-disabled='true'] {
    opacity: 0.45;
    cursor: default;
  }

  .bar :global(.zoom) {
    min-width: 50px;
    height: 30px;
    padding: 0 6px;
    border-radius: 7px;
    font-size: 13px;
    text-align: center;
  }

  .bar :global(.zoom:hover) {
    background: var(--pop-hover);
  }
</style>
