<script lang="ts">
  import type { Snippet } from 'svelte'

  let { label, error, children }: { label: string; error?: string | undefined; children: Snippet } = $props()
</script>

<div>
  <span>{label}</span>
  {#if error}<p role="alert">{error}</p>{/if}
  {@render children()}
</div>

<style>
  div {
    display: grid;
    gap: 7px;
    font-size: 13px;
    font-weight: 550;
  }

  p {
    color: var(--danger);
    line-height: 19px;
    font-weight: 400;
  }
</style>
