<script lang="ts">
  import Icon from '../lib/ui/Icon.svelte'
  import type { IconName } from '../lib/ui/icons'

  type Props = {
    name: string
    href: string
    depth: number
    icon?: IconName | undefined
    isCurrent: boolean
    isPublic?: boolean
    isOpen: boolean | undefined
    ontoggle: () => void
  }

  let { name, href, depth, icon, isCurrent, isPublic = false, isOpen, ontoggle }: Props = $props()
</script>

<div class={['row', { current: isCurrent }]} style:padding-left="{8 + depth * 16}px">
  {#if isOpen === undefined}
    <span class="toggle"></span>
  {:else}
    <button
      type="button"
      class="toggle"
      aria-label="Pages inside {name}"
      aria-expanded={isOpen}
      onclick={ontoggle}
    >
      <Icon name={isOpen ? 'down' : 'right'} size={13} />
    </button>
  {/if}
  <a {href} aria-current={isCurrent ? 'page' : undefined}>
    {#if icon}<Icon name={icon} />{/if}
    <span class="name">{name}</span>
    {#if isPublic}<span class="public"><Icon name="globe" size={13} label="Public" /></span>{/if}
  </a>
</div>

<style>
  .row {
    display: flex;
    align-items: center;
    height: 31px;
    padding-right: 8px;
    border-radius: 7px;
    color: var(--soft);
    font-size: 13.5px;
  }

  .row:hover {
    background: var(--hover);
  }

  .current {
    background: var(--sel) !important;
    color: var(--fg);
    font-weight: 600;
  }

  .toggle {
    flex: none;
    width: 23px;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    padding-right: 8px;
    color: var(--mut);
    border-radius: 7px;
  }

  button.toggle:hover {
    color: var(--fg);
  }

  a {
    flex: 1;
    min-width: 0;
    height: 100%;
    display: flex;
    align-items: center;
    gap: 9px;
    border-radius: 7px;
  }

  a :global(svg) {
    color: var(--mut);
  }

  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .public {
    margin-left: auto;
    color: var(--mut);
  }

  @media (max-width: 720px) {
    .row {
      height: 44px;
      font-size: 15px;
      border-radius: 9px;
    }
  }
</style>
