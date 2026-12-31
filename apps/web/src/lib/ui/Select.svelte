<script lang="ts" module>
  import type { IconName } from './icons'

  export type Option<Value> = {
    value: Value
    label: string
    icon?: IconName
    colour?: string | null
    lineAfter?: boolean
  }
</script>

<script lang="ts" generics="Value extends string | null">
  import type { Align } from './floating'
  import Icon from './Icon.svelte'
  import Surface from './Surface.svelte'

  type Props = {
    label: string
    value: Value
    options: Option<Value>[]
    look?: 'filter' | 'field' | 'quiet'
    align?: Align
    text?: string
    onchange: (value: Value) => void
  }

  let { label, value, options, look = 'filter', align = 'start', text, onchange }: Props = $props()

  let trigger = $state<HTMLButtonElement>()
  let isOpen = $state(false)

  const current = $derived(options.find((option) => option.value === value))

  function choose(chosen: Value): void {
    isOpen = false
    trigger?.focus()

    if (chosen !== value) {
      onchange(chosen)
    }
  }

  function press(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      isOpen = true
    }
  }
</script>

<button
  bind:this={trigger}
  type="button"
  class="select {look}"
  aria-label="{label}: {text ?? current?.label ?? ''}"
  aria-haspopup="listbox"
  aria-expanded={isOpen}
  onclick={() => (isOpen = !isOpen)}
  onkeydown={press}
>
  {#if current?.icon && look === 'field'}<Icon name={current.icon} colour={current.colour} />{/if}
  <span>{text ?? current?.label ?? label}</span>
  <Icon name="down" size={14} />
</button>

{#if isOpen && trigger}
  <Surface
    anchor={trigger}
    role="listbox"
    {label}
    align={look === 'field' ? 'stretch' : align}
    onclose={() => (isOpen = false)}
  >
    {#each options as option (option.value)}
      <button
        type="button"
        class="menu-item"
        role="option"
        aria-selected={option.value === value}
        tabindex="-1"
        onclick={() => choose(option.value)}
      >
        <span class="chosen">
          {#if option.value === value}<Icon name="check" size={13} />{/if}
        </span>
        {#if option.icon}<Icon name={option.icon} colour={option.colour} />{/if}
        <span class="option">{option.label}</span>
      </button>
      {#if option.lineAfter}
        <div class="menu-line" role="separator"></div>
      {/if}
    {/each}
  </Surface>
{/if}

<style>
  .select {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    height: 32px;
    padding: 0 12px;
    border-radius: 8px;
    font-size: 13px;
    font-weight: 500;
    white-space: nowrap;
    max-width: 100%;
  }

  .select span {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .filter {
    background: var(--raise);
  }

  .filter:hover {
    background: var(--hover);
  }

  .field {
    display: flex;
    width: 100%;
    height: 40px;
    gap: 9px;
    background: var(--well);
    border-radius: 9px;
    font-size: 14px;
    font-weight: 400;
  }

  .field:hover {
    background: var(--pop-hover);
  }

  .field span {
    flex: 1;
  }

  .quiet {
    padding: 0 9px;
    color: var(--soft);
  }

  .quiet:hover,
  .quiet[aria-expanded='true'] {
    background: var(--hover);
    color: var(--fg);
  }

  .option {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .chosen {
    width: 16px;
    flex: none;
  }

  @media (max-width: 720px) {
    .filter {
      height: 36px;
    }
  }
</style>
