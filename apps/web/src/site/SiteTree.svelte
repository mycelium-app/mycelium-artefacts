<script lang="ts">
  import { SvelteSet } from 'svelte/reactivity'

  import TreeRow from '../frame/TreeRow.svelte'
  import type { Contents } from './site.svelte'

  let { pages, current }: { pages: Contents['pages']; current: string | undefined } = $props()

  const open = new SvelteSet<string>()

  const inside = (parentId: string | null) => pages.filter((page) => page.parentId === parentId)

  function toggle(id: string): void {
    if (!open.delete(id)) {
      open.add(id)
    }
  }

  $effect(() => {
    let shown = pages.find((page) => page.id === current)

    while (shown) {
      open.add(shown.id)
      const { parentId } = shown
      shown = pages.find((page) => page.id === parentId)
    }
  })
</script>

{#snippet branch(parentId: string | null, depth: number)}
  {#each inside(parentId) as page (page.id)}
    {const hasInside = $derived(inside(page.id).length > 0)}
    <li>
      <TreeRow
        name={page.title}
        href="/{page.id}"
        {depth}
        isCurrent={page.id === current}
        isOpen={hasInside ? open.has(page.id) : undefined}
        ontoggle={() => toggle(page.id)}
      />
      {#if hasInside && open.has(page.id)}<ul>{@render branch(page.id, depth + 1)}</ul>{/if}
    </li>
  {/each}
{/snippet}

<ul>{@render branch(null, 0)}</ul>

<style>
  ul {
    list-style: none;
    padding: 0;
  }
</style>
