<script lang="ts">
  import type { Command } from 'prosemirror-state'
  import type { EditorView } from 'prosemirror-view'

  import { KINDS } from '../lib/kinds'
  import { library } from '../lib/library.svelte'
  import { floating } from '../lib/ui/floating'
  import Icon from '../lib/ui/Icon.svelte'
  import type { IconName } from '../lib/ui/icons'
  import { insert } from './commands'
  import type { Slash } from './slash'

  type Item = { group: string; label: string; icon: IconName; hint?: string; run: () => void }
  type Props = { view: EditorView; slash: Slash; ondismiss: () => void }

  const MOST_FOUND = 8

  let { view, slash, ondismiss }: Props = $props()

  let step = $state<'blocks' | 'pages' | 'artefacts'>('blocks')
  let chosen = $state(0)
  let list: HTMLElement

  function apply(command: Command): void {
    view.dispatch(view.state.tr.delete(slash.from, slash.to))
    command(view.state, view.dispatch)
    view.focus()
  }

  function pick(next: 'pages' | 'artefacts'): void {
    view.dispatch(view.state.tr.delete(slash.from + 1, slash.to))
    step = next
    chosen = 0
  }

  const blocks: Item[] = [
    { group: 'Text', label: 'Heading', icon: 'heading', hint: '##', run: () => apply(insert.heading) },
    { group: 'Text', label: 'To-do list', icon: 'checkbox', hint: '[]', run: () => apply(insert.tasks) },
    { group: 'Text', label: 'Bulleted list', icon: 'bullets', hint: '-', run: () => apply(insert.bullets) },
    { group: 'Text', label: 'Table', icon: 'table', run: () => apply(insert.table) },
    { group: 'Text', label: 'Note', icon: 'info', run: () => apply(insert.note) },
    { group: 'Text', label: 'Code', icon: 'code', hint: '```', run: () => apply(insert.code) },
    { group: 'Link or embed', label: 'Page', icon: 'page', run: () => pick('pages') },
    { group: 'Link or embed', label: 'Artefact', icon: 'design', run: () => pick('artefacts') },
  ]
  const pages = $derived<Item[]>(
    (library.pages ?? []).map(({ id, title }) => ({
      group: 'Link to a page',
      label: title,
      icon: 'page',
      run: () => apply(insert.pageLink(id, title)),
    })),
  )
  const artefacts = $derived<Item[]>(
    (library.artefacts ?? []).map(({ id, title, kind }) => ({
      group: 'Embed an artefact',
      label: title,
      icon: KINDS[kind].icon,
      run: () => apply(insert.embed(id, title)),
    })),
  )
  const found = $derived(
    { blocks, pages, artefacts }[step]
      .filter(({ label }) => label.toLowerCase().includes(slash.query))
      .slice(0, step === 'blocks' ? blocks.length : MOST_FOUND),
  )

  export function press(event: KeyboardEvent): boolean {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]

    if (event.key === 'Escape') {
      ondismiss()

      return true
    }

    if (found.length === 0) {
      return false
    }

    if (step) {
      chosen = (chosen + step + found.length) % found.length
      list.querySelectorAll('[role=option]')[chosen]?.scrollIntoView({ block: 'nearest' })

      return true
    }

    if (event.key === 'Enter' || event.key === 'Tab') {
      found[Math.min(chosen, found.length - 1)]?.run()

      return true
    }

    return false
  }

  function caret() {
    const { left, top, bottom } = view.coordsAtPos(slash.from)

    return { left, right: left, top, bottom, width: 0 }
  }

  function pressOutside(event: PointerEvent): void {
    if (!list.contains(event.target as Node)) {
      ondismiss()
    }
  }

  $effect(() => {
    void slash.query
    chosen = 0
  })
</script>

<svelte:document onpointerdowncapture={pressOutside} />

<div class="slash" bind:this={list} role="listbox" aria-label="Insert" {@attach floating(caret, 'start')}>
  {#each found as item, index (item.group + item.label + index)}
    {#if item.group !== found[index - 1]?.group}<div class="menu-heading">{item.group}</div>{/if}
    <button
      type="button"
      class={['menu-item', { chosen: index === chosen }]}
      role="option"
      aria-selected={index === chosen}
      tabindex="-1"
      onpointerdown={(event) => event.preventDefault()}
      onclick={item.run}
    >
      <Icon name={item.icon} /><span>{item.label}</span>
      {#if item.hint}<span class="hint">{item.hint}</span>{/if}
    </button>
  {:else}
    <div class="menu-heading">Nothing matches.</div>
  {/each}
</div>

<style>
  .slash {
    position: fixed;
    inset: auto;
    margin: 0;
    border: 0;
    width: 290px;
    max-width: calc(100vw - 16px);
    overflow: auto;
    background: var(--pop);
    color: var(--fg);
    border-radius: 12px;
    padding: 6px;
    box-shadow: 0 14px 40px var(--shadow);
  }

  .chosen {
    background: var(--pop-hover);
  }

  .menu-item span:not(.hint) {
    overflow: hidden;
    text-overflow: ellipsis;
  }
</style>
