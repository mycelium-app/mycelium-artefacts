<script lang="ts">
  import type { Snippet } from 'svelte'

  let { children, panel }: { children: Snippet; panel?: Snippet | undefined } = $props()
</script>

<div class="columns">
  <div class="main">{@render children()}</div>
  {@render panel?.()}
</div>

<style>
  .columns {
    flex: 1;
    min-height: 0;
    display: flex;
  }

  .main {
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }

  @media (max-width: 720px) {
    .columns {
      flex-direction: column;
    }
  }
</style>
