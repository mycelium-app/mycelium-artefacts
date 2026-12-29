<script lang="ts">
  import { phone } from '../lib/media.svelte'
  import Icon from '../lib/ui/Icon.svelte'

  let { isStarred, onclick }: { isStarred: boolean; onclick: () => void } = $props()
</script>

{#if !phone.current}
  <button
    type="button"
    class={['icon-button', { isStarred }]}
    aria-label="Star"
    aria-pressed={isStarred}
    {onclick}
  >
    <Icon name={isStarred ? 'star_filled' : 'star'} size={17} />
  </button>
{/if}

<style>
  .isStarred {
    background: none;
    color: var(--warn);
  }

  .isStarred:hover {
    background: var(--hover);
    color: var(--warn);
  }
</style>
