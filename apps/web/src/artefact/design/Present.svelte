<script lang="ts">
  import Stage from '../Stage.svelte'
  import type { DesignEditor } from './editor.svelte'

  let { editor }: { editor: DesignEditor } = $props()

  let width = $state(0)
  let height = $state(0)

  const at = $derived(editor.presenting ?? 0)
  const artboard = $derived(editor.artboards[at])
  const frame = $derived(artboard && editor.frameOf(artboard))
  const scale = $derived(artboard ? Math.min(width / artboard.w, height / artboard.h) : 1)
</script>

<Stage
  label={artboard?.name ?? ''}
  {at}
  count={editor.artboards.length}
  onstep={(next) => (editor.presenting = next)}
  onclose={() => (editor.presenting = undefined)}
>
  <div class="room" bind:clientWidth={width} bind:clientHeight={height}>
    {#if artboard && frame}
      <iframe
        src={frame}
        title={artboard.name}
        sandbox="allow-scripts"
        style:width="{artboard.w}px"
        style:height="{artboard.h}px"
        style:transform="translate(-50%, -50%) scale({scale})"
      ></iframe>
    {/if}
  </div>
</Stage>

<style>
  .room {
    position: absolute;
    inset: 0;
    overflow: hidden;
  }

  iframe {
    position: absolute;
    left: 50%;
    top: 50%;
    border: 0;
    background: #fff;
    color-scheme: normal;
  }
</style>
