<script lang="ts">
  import type { Snippet } from 'svelte'

  import { timeOf, whenOf } from '../lib/format'
  import Icon from '../lib/ui/Icon.svelte'
  import type { IconName } from '../lib/ui/icons'

  type Props = {
    title: string
    from?: string | undefined
    at: string
    icon: IconName
    isAgent?: boolean
    children?: Snippet
    actions: Snippet
  }

  let { title, from, at, icon, isAgent = false, children, actions }: Props = $props()
</script>

<section class="card" aria-label={title}>
  <header>
    <span class={{ isAgent }}><Icon name={icon} size={isAgent ? 13 : 18} /></span>
    <b>{title}</b>
    {#if from}<small>{from}</small>{/if}
    <time datetime={at} title={timeOf(at)}>{whenOf(at)}</time>
  </header>
  {@render children?.()}
  <div class="actions">{@render actions()}</div>
</section>

<style>
  .card {
    background: var(--raise);
    border-radius: 12px;
    padding: 13px 15px;
    display: grid;
    gap: 9px;
    font-size: 14px;
    line-height: 21px;
  }

  header {
    display: flex;
    gap: 9px;
    align-items: center;
  }

  span {
    flex: none;
    color: var(--acc);
  }

  .isAgent {
    width: 22px;
    height: 22px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: var(--warn);
    color: var(--bg);
  }

  b {
    font-weight: 600;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  small,
  time {
    color: var(--mut);
    font-size: 13px;
    white-space: nowrap;
  }

  time {
    margin-left: auto;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 8px;
  }
</style>
