<script lang="ts">
  import { untrack } from 'svelte'

  import type { Source } from '../source.svelte'
  import type { Drawing, Shown } from './excalidraw'

  let { source }: { source: Source } = $props()

  let drawn = $state.raw<Shown>()
  let hasFailed = $state(false)
  let shown: unknown

  function open(host: HTMLElement): () => void {
    let isClosed = false

    import('./excalidraw').then(
      ({ openDrawing }) => {
        if (!isClosed) {
          shown = source.value
          drawn = openDrawing(host, {
            drawing: source.value as Drawing,
            isReadOnly: source.isReadOnly,
            theme: getComputedStyle(host).colorScheme.includes('light') ? 'light' : 'dark',
            onchange: (drawing) => {
              shown = drawing
              source.edit(drawing)
            },
          })
        }
      },
      () => (hasFailed = true),
    )

    return () => {
      isClosed = true
      drawn?.close()
    }
  }

  $effect(() => {
    const { value } = source

    if (drawn && value !== shown) {
      shown = value
      drawn.show(value as Drawing)
    }
  })
</script>

{#if hasFailed}
  <p role="alert">The drawing editor did not load. Reload the page to try again.</p>
{:else}
  <div role="group" aria-label="Drawing" {@attach (host) => untrack(() => open(host))}></div>
{/if}

<style>
  div {
    flex: 1;
    min-height: 0;
    line-height: normal;
  }

  p {
    padding: 8px 24px;
    color: var(--danger);
  }
</style>
