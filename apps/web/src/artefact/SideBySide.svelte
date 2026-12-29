<script lang="ts">
  import type { Snippet } from 'svelte'

  type Side = { label: string; content: Snippet }

  let { left, right, height }: { left: Side; right: Side; height?: string } = $props()
</script>

<div class="sides" style:height>
  {#each [left, right] as side, index (index)}
    <section aria-label={side.label}>
      <h2>{side.label}</h2>
      <div class="content">{@render side.content()}</div>
    </section>
  {/each}
</div>

<style>
  .sides {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template: minmax(0, 1fr) / minmax(0, 1fr) minmax(0, 1fr);
    gap: 20px;
    padding: 0 24px 24px;
  }

  section {
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  h2 {
    font-size: 13px;
    font-weight: 600;
    color: var(--soft);
  }

  .content {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    background: var(--raise);
    border-radius: 8px;
    overflow: hidden;
  }

  @media (max-width: 720px) {
    .sides {
      flex: none;
      height: auto !important;
      grid-template: auto auto / minmax(0, 1fr);
      padding: 0 14px 24px;
    }

    .content {
      flex: none;
      height: 60vh;
    }
  }
</style>
