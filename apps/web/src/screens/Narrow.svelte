<script lang="ts">
  import type { Snippet } from 'svelte'

  import Header from '../frame/Header.svelte'
  import { phone } from '../lib/media.svelte'

  type Props = { title: string; children: Snippet }

  let { title, children }: Props = $props()
</script>

<svelte:head><title>{title}</title></svelte:head>

{#if phone.current}<Header {title} />{/if}
<div class="scroll">
  <div class="content">
    {#if !phone.current}<h1>{title}</h1>{/if}
    {@render children()}
  </div>
</div>

<style>
  .scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }

  .content {
    width: 760px;
    max-width: 100%;
    margin: 0 auto;
    padding: 12px 0 40px;
  }

  h1 {
    font-size: 20px;
    line-height: 30px;
    font-weight: 650;
  }

  .content :global(.line) {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 48px;
  }

  .content :global(.line > :first-child) {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  @media (max-width: 720px) {
    .content {
      padding: 0 16px 32px;
    }
  }
</style>
