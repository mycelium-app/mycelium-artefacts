<script lang="ts">
  import type { Source } from '../source.svelte'
  import type { Artboard } from './doc'

  let { artboard, source }: { artboard: Artboard | undefined; source: Source } = $props()

  let width = $state(0)
  let height = $state(0)

  const scale = $derived(artboard ? Math.min(width / artboard.w, height / artboard.h, 1) : 1)
</script>

<div bind:clientWidth={width} bind:clientHeight={height}>
  {#if artboard}
    <iframe
      src={source.view(`artboards/${encodeURIComponent(artboard.id)}`)}
      title={artboard.name}
      sandbox="allow-scripts"
      style:width="{artboard.w}px"
      style:height="{artboard.h}px"
      style:transform="translateX(-50%) scale({scale})"
    ></iframe>
  {:else}
    <p>Not in this version.</p>
  {/if}
</div>

<style>
  div {
    flex: 1;
    position: relative;
    overflow: hidden;
    background: var(--bg);
  }

  iframe {
    position: absolute;
    left: 50%;
    top: 0;
    transform-origin: 50% 0;
    border: 0;
    background: #fff;
    color-scheme: normal;
  }

  p {
    padding: 14px 16px;
    color: var(--mut);
  }
</style>
