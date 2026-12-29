<script lang="ts">
  import type { Anchor } from '../threads.svelte'
  import { boundsOf, findItem } from './doc'
  import type { DesignEditor } from './editor.svelte'
  import { type Point, toScreen } from './viewport'

  let { editor }: { editor: DesignEditor } = $props()

  const threads = $derived(editor.threads)
  const pins = $derived(
    (threads?.open ?? []).flatMap((thread) => {
      const place = placeOf(thread.anchor as Anchor | null)

      return place ? [{ thread, place }] : []
    }),
  )
  const pending = $derived(placeOf(threads?.pendingAnchor))

  function placeOf(anchor: Anchor | null | undefined): Point | undefined {
    if (!anchor || anchor.page !== editor.page.id) {
      return undefined
    }

    const item = findItem(editor.design, anchor.item)

    if (anchor.item && !item) {
      return undefined
    }

    const origin = item ? boundsOf(item) : { x: 0, y: 0 }

    return toScreen(editor.viewport, { x: origin.x + anchor.x, y: origin.y + anchor.y })
  }
</script>

{#each pins as { thread, place } (thread.id)}
  <button
    type="button"
    class={{ chosen: thread.id === threads?.current?.id }}
    aria-label="Comment {thread.number}: {thread.body}"
    style:left="{place.x}px"
    style:top="{place.y}px"
    onclick={() => threads?.choose(thread.id)}
  >
    {thread.number}
  </button>
{/each}
{#if pending}<span style:left="{pending.x}px" style:top="{pending.y}px"></span>{/if}

<style>
  button,
  span {
    position: absolute;
    width: 26px;
    height: 26px;
    margin: -13px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: var(--acc);
    color: var(--on-acc);
    font-size: 12px;
    font-weight: 700;
    box-shadow: 0 1px 4px var(--shadow);
  }

  button:hover {
    background: var(--acc-hover);
  }

  .chosen {
    outline: 2px solid var(--fg);
  }
</style>
