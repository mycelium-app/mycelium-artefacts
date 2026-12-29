<script lang="ts">
  import Header from '../frame/Header.svelte'
  import { library } from '../lib/library.svelte'
  import { listed } from '../lib/listed'
  import ItemList from './ItemList.svelte'

  const isStarred = (item: { isStarred: boolean }) => item.isStarred
  const collections = $derived((library.collections ?? []).filter(isStarred).map(listed.collection))
  const items = $derived(
    [
      ...(library.pages ?? []).filter(isStarred).map(listed.page),
      ...(library.artefacts ?? []).filter(isStarred).map(listed.artefact),
    ].toSorted((a, b) => (b.editedAt ?? '').localeCompare(a.editedAt ?? '')),
  )
  const shown = $derived([...collections, ...items])
</script>

<svelte:head><title>Starred</title></svelte:head>
<Header title="Starred" />
<div class="scroll">
  {#if shown.length === 0}<p>Nothing is starred.</p>{/if}
  <ItemList items={shown} />
</div>

<style>
  .scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 2px 24px 24px;
  }

  p {
    color: var(--mut);
  }

  @media (max-width: 720px) {
    .scroll {
      padding: 0 18px 24px;
    }
  }
</style>
