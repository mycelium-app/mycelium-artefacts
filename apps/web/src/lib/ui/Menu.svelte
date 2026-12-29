<script lang="ts" module>
  import type { IconName } from './icons'

  export type MenuItem =
    | {
        label: string
        icon?: IconName
        hint?: string
        isDanger?: boolean
        run: () => void
      }
    | 'separator'
    | { heading: string }
</script>

<script lang="ts">
  import type { Snippet } from 'svelte'

  import type { Align } from './floating'
  import Icon from './Icon.svelte'
  import Surface from './Surface.svelte'

  type Props = {
    label: string
    items: MenuItem[]
    align?: Align
    width?: number
    class?: string
    children: Snippet
  }

  let { label, items, align = 'end', width, class: look = 'icon-button', children }: Props = $props()

  let trigger = $state<HTMLButtonElement>()
  let isOpen = $state(false)

  function choose(run: () => void): void {
    isOpen = false
    trigger?.focus()
    run()
  }
</script>

<button
  bind:this={trigger}
  type="button"
  class={look}
  aria-label={label}
  aria-haspopup="menu"
  aria-expanded={isOpen}
  onclick={() => (isOpen = !isOpen)}
>
  {@render children()}
</button>

{#if isOpen && trigger}
  <Surface anchor={trigger} role="menu" {label} {align} {width} onclose={() => (isOpen = false)}>
    {#each items as item, index (index)}
      {#if item === 'separator'}
        <div class="menu-line" role="separator"></div>
      {:else if 'heading' in item}
        <div class="menu-heading">{item.heading}</div>
      {:else}
        <button
          type="button"
          class={['menu-item', { danger: item.isDanger }]}
          role="menuitem"
          tabindex="-1"
          onclick={() => choose(item.run)}
        >
          {#if item.icon}<Icon name={item.icon} />{/if}
          {item.label}
          {#if item.hint}<span class="hint">{item.hint}</span>{/if}
        </button>
      {/if}
    {/each}
  </Surface>
{/if}
