<script lang="ts">
  import type { DesignEditor } from './editor.svelte'
  import { type Item, labelOf } from './doc'

  let { editor, item }: { editor: DesignEditor; item: Item } = $props()

  const isEditing = $derived(editor.editingId === item.id)
  const isEntered = $derived(editor.enteredId === item.id)
  const isSelected = $derived(editor.selectedId === item.id)

  function start(field: HTMLTextAreaElement | HTMLInputElement): void {
    field.focus()
    field.select()
  }

  function finish(text: string): void {
    if (editor.editingId !== item.id) {
      return
    }

    editor.editingId = undefined

    if ((item.type === 'text' || item.type === 'note') && text !== item.text) {
      editor.patch(item.id, { text })
    }
  }

  function rename(name: string): void {
    if (editor.renamingId !== item.id) {
      return
    }

    editor.renamingId = undefined

    if (item.type === 'artboard' && name.trim() && name.trim() !== item.name) {
      editor.patch(item.id, { name: name.trim() })
    }
  }

  function press(event: KeyboardEvent & { currentTarget: HTMLElement }): void {
    if (event.key === 'Escape' || (event.key === 'Enter' && event.currentTarget.tagName === 'INPUT')) {
      event.preventDefault()
      event.currentTarget.blur()
    }

    event.stopPropagation()
  }

  function open(): void {
    if (item.type === 'artboard') {
      editor.enteredId = item.id
    } else if (!editor.isReadOnly && (item.type === 'text' || item.type === 'note')) {
      editor.editingId = item.id
    }
  }

  function pressItem(event: KeyboardEvent): void {
    if (event.target === event.currentTarget && event.key === 'Enter') {
      event.preventDefault()
      open()
    }
  }
</script>

{#snippet words(label: string, text: string)}
  {#if isEditing}
    <textarea
      aria-label={label}
      value={text}
      rows={Math.max(1, text.split('\n').length)}
      {@attach start}
      onblur={(event) => finish(event.currentTarget.value)}
      onkeydown={press}></textarea>
  {:else}
    {text}
  {/if}
{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
  class="item {item.type}"
  role="group"
  tabindex="0"
  aria-label={labelOf(item)}
  aria-current={isSelected ? 'true' : undefined}
  style:left="{'x' in item ? item.x : 0}px"
  style:top="{'y' in item ? item.y : 0}px"
  style:width={'w' in item ? `${item.w}px` : undefined}
  style:height={'h' in item ? `${item.h}px` : undefined}
  onfocus={() => editor.select(item.id)}
  onkeydown={pressItem}
  ondblclick={open}
>
  {#if item.type === 'artboard'}
    {const frame = $derived(editor.frameOf(item))}
    {#if editor.renamingId === item.id}
      <input
        class="name"
        aria-label="Artboard name"
        value={item.name}
        {@attach start}
        onblur={(event) => rename(event.currentTarget.value)}
        onkeydown={press}
      />
    {:else}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <span
        class="name"
        ondblclick={(event) => {
          event.stopPropagation()
          editor.renamingId = editor.isReadOnly ? undefined : item.id
        }}
      >
        {item.name}
      </span>
    {/if}
    {#if frame}
      <iframe
        class={{ isEntered }}
        src={frame}
        title={item.name}
        sandbox="allow-scripts"
        loading="lazy"
        tabindex={isEntered ? 0 : -1}
      ></iframe>
    {/if}
  {:else if item.type === 'path'}
    <svg width="1" height="1" aria-hidden="true">
      <polyline
        points={item.points.map((point) => point.join(',')).join(' ')}
        stroke={item.color}
        stroke-width={item.width}
      />
    </svg>
  {:else if item.type === 'text'}
    <div class="words" style:font-size="{item.size}px" style:color={item.color}>
      {@render words('Text', item.text)}
    </div>
  {:else if item.type === 'note'}
    <div class="words">{@render words('Note', item.text)}</div>
  {:else}
    <span
      class="shape"
      style:background={item.fill}
      style:border={item.stroke ? `2px solid ${item.stroke}` : undefined}
      style:border-radius={item.type === 'ellipse' ? '50%' : `${item.radius}px`}
    ></span>
  {/if}
</div>

<style>
  .item {
    position: absolute;
    outline: none;
  }

  .artboard {
    background: #fff;
  }

  .name {
    position: absolute;
    left: 0;
    bottom: 100%;
    width: calc(100% / var(--inverse));
    padding-bottom: 8px;
    transform: scale(var(--inverse));
    transform-origin: left bottom;
    color: var(--mut);
    font-size: 12px;
    line-height: 16px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .item[aria-current] .name {
    color: var(--fg);
  }

  iframe {
    display: block;
    width: 100%;
    height: 100%;
    border: 0;
    pointer-events: none;
    color-scheme: normal;
  }

  .isEntered {
    pointer-events: auto;
  }

  .shape {
    display: block;
    width: 100%;
    height: 100%;
  }

  .words {
    height: 100%;
    line-height: 1.4;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .note .words {
    padding: 12px;
    background: #f6e6a8;
    color: #2b2718;
    box-shadow: 0 2px 8px #0006;
    overflow: hidden;
    font-size: 15px;
  }

  textarea {
    width: 100%;
    height: 100%;
    resize: none;
    outline: none;
  }

  svg {
    overflow: visible;
    display: block;
  }

  polyline {
    fill: none;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
</style>
