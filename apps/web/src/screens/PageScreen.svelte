<script lang="ts">
  import { untrack } from 'svelte'

  import CommentsPanel from '../artefact/CommentsPanel.svelte'
  import SuggestedPage from '../artefact/SuggestedPage.svelte'
  import { Suggestions } from '../artefact/suggestions.svelte'
  import { Threads } from '../artefact/threads.svelte'
  import type { Heading } from '../editor/headings'
  import PageEditor from '../editor/PageEditor.svelte'
  import { LivePage } from '../editor/live-page.svelte'
  import { appReferences } from '../editor/references'
  import Header from '../frame/Header.svelte'
  import { addressOf, copyText, createPage, downloadPage, rename, setStar } from '../lib/actions.svelte'
  import { dialogs } from '../lib/dialogs.svelte'
  import { editedOf } from '../lib/format'
  import { library } from '../lib/library.svelte'
  import { collectionIcon } from '../lib/listed'
  import { phone } from '../lib/media.svelte'
  import { router } from '../lib/router.svelte'
  import Icon from '../lib/ui/Icon.svelte'
  import Menu, { type MenuItem } from '../lib/ui/Menu.svelte'
  import Columns from './Columns.svelte'
  import Document from './Document.svelte'
  import PageHistory from './PageHistory.svelte'
  import ShareButton from '../sharing/ShareButton.svelte'
  import StarButton from './StarButton.svelte'
  import Title from './Title.svelte'

  let { id }: { id: string } = $props()

  const page = $derived(library.page(id)!)
  const collection = $derived(library.collection(page.collectionId))
  const openPanel = $derived(router.query.get('panel'))
  const live = untrack(() => new LivePage(id))
  const threads = untrack(() => new Threads('page', id))
  const suggestions = untrack(() => new Suggestions('page', id))

  let headings = $state.raw<Heading[]>([])
  let editor = $state<PageEditor>()

  function toggle(name: string): void {
    router.go(`${addressOf.page(id)}${openPanel === name ? '' : `?panel=${name}`}`, { replace: true })
  }

  const items = $derived.by((): MenuItem[] => {
    const move: MenuItem = {
      label: 'Move to',
      icon: 'arrow',
      run: () => dialogs.open({ kind: 'place-page', id }),
    }
    const inside: MenuItem[] = page.isReadOnly
      ? []
      : [
          {
            label: 'Add a page inside',
            icon: 'page',
            run: () => void createPage({ collectionId: page.collectionId, parentId: id }),
          },
          ...(page.isInstructions ? [] : [move]),
        ]
    const onPhone: MenuItem[] = [
      {
        label: page.isStarred ? 'Remove star' : 'Star',
        icon: 'star',
        run: () => setStar('page', page),
      },
      { label: 'History', icon: 'clock', run: () => toggle('history') },
    ]
    const removal: MenuItem[] = [
      'separator',
      {
        label: 'Delete',
        icon: 'trash',
        isDanger: true,
        run: () => dialogs.open({ kind: 'delete', target: 'page', id }),
      },
    ]

    return [
      ...inside,
      ...(phone.current ? onPhone : []),
      {
        label: 'Copy link',
        icon: 'link',
        run: () => void copyText(`${location.origin}${addressOf.page(id)}`),
      },
      { label: 'Download as Markdown', icon: 'download', run: () => void downloadPage(page) },
      ...(page.isReadOnly || page.isInstructions ? [] : removal),
    ]
  })

  $effect(() => () => live.close())
</script>

<svelte:head><title>{page.title}</title></svelte:head>

{#snippet header()}
  <Header backTo={collection ? addressOf.collection(collection.id) : '/'}>
    {#snippet crumb()}
      {#if collection}
        <a href={router.to(addressOf.collection(collection.id))}>
          <Icon name={collectionIcon(collection)} colour={collection.colour} />{collection.name}
        </a>
        <Icon name="right" size={13} />
      {/if}
      <b>{page.title}</b>
    {/snippet}
    <StarButton isStarred={page.isStarred} onclick={() => setStar('page', page)} />
    <button
      type="button"
      class="icon-button"
      aria-label="Comments"
      aria-pressed={openPanel === 'comments'}
      onclick={() => toggle('comments')}
    >
      <Icon name="comment" size={17} />
    </button>
    {#if !phone.current}
      <button
        type="button"
        class="icon-button"
        aria-label="History"
        aria-pressed={openPanel === 'history'}
        onclick={() => toggle('history')}
      >
        <Icon name="clock" size={17} />
      </button>
    {/if}
    <ShareButton kind="page" {id} name={page.title} />
    <Menu label="More for this page" {items} width={230}><Icon name="more" size={17} /></Menu>
  </Header>
{/snippet}

{#if openPanel === 'history'}
  <PageHistory {page} {header} onclose={() => toggle('history')} />
{:else}
  <Columns>
    {@render header()}
    <Document headings={suggestions.first ? [] : headings}>
      <Title
        title={page.title}
        isReadOnly={page.isReadOnly}
        onsave={(title) => rename('page', id, title)}
        onleave={() => editor?.focus()}
      />
      <div class="by">
        Edited {editedOf(page.editedAt)} by {page.editedByKind === 'person' ? 'you' : page.editedByName}
      </div>
      {#if suggestions.first}
        {const suggestion = $derived(suggestions.first)}
        {#key suggestion.id}
          <SuggestedPage
            {id}
            title={page.title}
            {suggestion}
            ondecide={(decision) => suggestions.decide(suggestion, decision)}
          />
        {/key}
      {:else if live.isLoaded}
        <PageEditor
          bind:this={editor}
          {live}
          isReadOnly={page.isReadOnly}
          references={appReferences}
          onheadings={(found) => (headings = found)}
        />
      {/if}
    </Document>
    {#snippet panel()}
      {#if openPanel === 'comments'}
        <CommentsPanel {threads} onclose={() => toggle('comments')} />
      {/if}
    {/snippet}
  </Columns>
{/if}

<style>
  .by {
    color: var(--mut);
    font-size: 13px;
    margin: 6px 0 20px;
  }
</style>
