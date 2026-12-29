<script lang="ts">
  import Header from '../frame/Header.svelte'
  import { createPage, setStar } from '../lib/actions.svelte'
  import { dialogs } from '../lib/dialogs.svelte'
  import { library } from '../lib/library.svelte'
  import { collectionIcon, listed } from '../lib/listed'
  import Icon from '../lib/ui/Icon.svelte'
  import Menu from '../lib/ui/Menu.svelte'
  import ShareButton from '../sharing/ShareButton.svelte'
  import Overview from './Overview.svelte'
  import StarButton from './StarButton.svelte'

  let { id }: { id: string } = $props()

  const collection = $derived(library.collection(id)!)
  const pages = $derived(library.pagesIn(id, null))
  const artefacts = $derived((library.artefacts ?? []).filter((artefact) => artefact.collectionId === id))
  const icon = $derived(collectionIcon(collection))
</script>

<svelte:head><title>{collection.name}</title></svelte:head>

<Header>
  {#snippet crumb()}
    <Icon name={icon} colour={collection.colour} /><b>{collection.name}</b>
  {/snippet}
  <StarButton isStarred={collection.isStarred} onclick={() => setStar('collection', collection)} />
  <ShareButton kind="collection" {id} name={collection.name} />
  {#if !collection.builtin}
    <button
      type="button"
      class="button main"
      onclick={() => createPage({ collectionId: id, parentId: null })}
    >
      <Icon name="add" size={15} />New page
    </button>
    <Menu
      label="More for {collection.name}"
      width={230}
      items={[
        { label: 'Edit', icon: 'edit', run: () => dialogs.open({ kind: 'collection', id }) },
        'separator',
        {
          label: 'Delete',
          icon: 'trash',
          isDanger: true,
          run: () => dialogs.open({ kind: 'delete', target: 'collection', id }),
        },
      ]}
    >
      <Icon name="more" size={17} />
    </Menu>
  {/if}
</Header>

<Overview
  name={collection.name}
  icon={collection.icon ? icon : undefined}
  colour={collection.colour}
  description={collection.description}
  pages={pages.map(listed.page)}
  artefacts={artefacts.map(listed.artefact)}
/>
