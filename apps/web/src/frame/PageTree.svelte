<script lang="ts">
  import { untrack } from 'svelte'

  import { addressOf } from '../lib/actions.svelte'
  import { library } from '../lib/library.svelte'
  import { router } from '../lib/router.svelte'
  import { collectionIcon } from '../lib/listed'
  import type { Collection, PageSummary } from '../lib/wire'
  import { expanded } from './expanded.svelte'
  import TreeRow from './TreeRow.svelte'

  type Row = { id: string; name: string; href: string; hasInside: boolean; isPublic: boolean }

  function pathTo(page: PageSummary | undefined): string[] {
    if (!page) {
      return []
    }

    const parent = page.parentId ? pathTo(library.page(page.parentId)) : [page.collectionId]

    return page.parentId ? [...parent, page.parentId] : parent
  }

  $effect(() => {
    const [, kind, id = ''] = router.path.split('/')

    untrack(() => {
      if (kind === 'pages') {
        expanded.show([...pathTo(library.page(id)), id])
      }

      if (kind === 'collections') {
        expanded.show([id])
      }
    })
  })
</script>

{#snippet row(item: Row, depth: number, collection?: Collection)}
  <TreeRow
    name={item.name}
    href={router.to(item.href)}
    {depth}
    icon={collection && collectionIcon(collection)}
    isCurrent={router.path === item.href}
    isPublic={item.isPublic}
    isOpen={item.hasInside ? expanded.has(item.id) : undefined}
    ontoggle={() => expanded.toggle(item.id)}
  />
{/snippet}

{#snippet pages(collectionId: string, parentId: string | null, depth: number)}
  {#each library.pagesIn(collectionId, parentId) as page (page.id)}
    {const hasInside = $derived(library.pagesIn(collectionId, page.id).length > 0)}
    <li>
      {@render row(
        { id: page.id, name: page.title, href: addressOf.page(page.id), hasInside, isPublic: page.isPublic },
        depth,
      )}
      {#if hasInside && expanded.has(page.id)}
        <ul>{@render pages(collectionId, page.id, depth + 1)}</ul>
      {/if}
    </li>
  {/each}
{/snippet}

<ul>
  {#each library.collections ?? [] as collection (collection.id)}
    {const hasInside = $derived(library.pagesIn(collection.id, null).length > 0)}
    <li>
      {@render row(
        {
          id: collection.id,
          name: collection.name,
          href: addressOf.collection(collection.id),
          hasInside,
          isPublic: collection.isPublic,
        },
        0,
        collection,
      )}
      {#if hasInside && expanded.has(collection.id)}
        <ul>{@render pages(collection.id, null, 1)}</ul>
      {/if}
    </li>
  {/each}
</ul>

<style>
  ul {
    list-style: none;
    padding: 0;
  }
</style>
