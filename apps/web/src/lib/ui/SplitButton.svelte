<script lang="ts">
  import Icon from './Icon.svelte'
  import Menu, { type MenuItem } from './Menu.svelte'

  type Props = { label: string; others: MenuItem[]; othersLabel: string; onclick: () => void }

  let { label, others, othersLabel, onclick }: Props = $props()
</script>

{#if others.length > 0}
  <span>
    <button type="button" class="button main" {onclick}>{label}</button>
    <Menu label={othersLabel} items={others} class="button main other"><Icon name="down" size={14} /></Menu>
  </span>
{:else}
  <button type="button" class="button main" {onclick}>{label}</button>
{/if}

<style>
  span {
    display: inline-flex;
    gap: 1px;
  }

  span > button {
    border-radius: 8px 0 0 8px;
  }

  span :global(.other) {
    border-radius: 0 8px 8px 0;
    padding: 0 7px;
  }
</style>
