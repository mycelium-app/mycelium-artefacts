<script lang="ts">
  import { onMount, untrack } from 'svelte'

  import { phone } from '../../lib/media.svelte'
  import { router } from '../../lib/router.svelte'
  import Canvas from '../design/Canvas.svelte'
  import CanvasBar from '../design/CanvasBar.svelte'
  import { DesignEditor } from '../design/editor.svelte'
  import Present from '../design/Present.svelte'
  import type { Source } from '../source.svelte'
  import type { Anchor, Threads } from '../threads.svelte'

  let { source, threads }: { source: Source; threads?: Threads | undefined } = $props()

  const editor = untrack(() => new DesignEditor(source, threads))

  let revealed: string | undefined

  $effect(() => {
    const wanted = phone.current
      ? (threads?.chosen ?? threads?.open.find(({ anchor }) => anchor)?.id)
      : threads?.chosen
    const thread = threads?.all.find(({ id }) => id === wanted)

    if (thread?.anchor && thread.id !== revealed) {
      revealed = thread.id
      requestAnimationFrame(() => editor.reveal(thread.anchor as Anchor))
    }
  })

  export function present(): void {
    editor.present()
  }

  onMount(() => {
    if (router.hash) {
      requestAnimationFrame(() => editor.show(router.hash))
    }
  })
</script>

<div class="design">
  <Canvas {editor} />
  <CanvasBar {editor} />
</div>
{#if editor.presenting !== undefined}<Present {editor} />{/if}

<style>
  .design {
    flex: 1;
    min-height: 0;
    position: relative;
    display: flex;
    flex-direction: column;
  }
</style>
