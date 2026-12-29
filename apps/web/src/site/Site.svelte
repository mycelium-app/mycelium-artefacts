<script lang="ts">
  import { iconOf } from '../lib/ui/icons'
  import Icon from '../lib/ui/Icon.svelte'
  import Notices from '../lib/ui/Notices.svelte'
  import { phone } from '../lib/media.svelte'
  import { router } from '../lib/router.svelte'
  import SearchScreen from '../screens/SearchScreen.svelte'
  import SiteArtefact from './SiteArtefact.svelte'
  import SiteCollection from './SiteCollection.svelte'
  import SitePage from './SitePage.svelte'
  import SiteTree from './SiteTree.svelte'
  import { site } from './site.svelte'

  const contents = $derived(site.contents)
  const [first, second] = $derived(router.path.split('/').slice(1))
  const pageId = $derived(first || (contents?.kind === 'page' ? contents.pages[0]?.id : undefined))
  const hasSidebar = $derived(
    contents !== undefined && (contents.kind === 'collection' || contents.pages.length > 1),
  )

  let isOpen = $state(false)

  site.start()

  $effect(() => {
    void router.path
    isOpen = false
  })
</script>

{#snippet screen()}
  {#if !contents}
    {#if site.error}<p role="alert">{site.error}</p>{/if}
  {:else if contents.artefact}
    {#key contents.artefact.latestVersion}<SiteArtefact artefact={contents.artefact} />{/key}
  {:else if first === 'artefacts' && second}
    {#key second}<SiteArtefact id={second} />{/key}
  {:else if first === 'search'}
    <SearchScreen
      path="/_site/search"
      hasFilters={false}
      addressOf={({ kind, id }) => (kind === 'page' ? `/${id}` : `/artefacts/${id}`)}
    />
  {:else if pageId}
    {#key pageId}<SitePage id={pageId} />{/key}
  {:else}
    <SiteCollection {contents} />
  {/if}
{/snippet}

<div class={['window', { hasSidebar }]}>
  {#if contents && hasSidebar}
    <aside aria-label={contents.title}>
      <header>
        <a class="name" href="/">
          <Icon
            name={contents.kind === 'page' ? 'page' : iconOf(contents.icon, 'notebook')}
            colour={contents.colour}
            size={18}
          />
          <span>{contents.title}</span>
        </a>
        {#if phone.current}
          <button
            type="button"
            class="icon-button"
            aria-label="Pages"
            aria-expanded={isOpen}
            onclick={() => (isOpen = !isOpen)}
          >
            <Icon name={isOpen ? 'close' : 'bullets'} size={18} />
          </button>
        {/if}
      </header>
      {#if !phone.current || isOpen}
        <a class="search" href="/search" aria-current={first === 'search' ? 'page' : undefined}>
          <Icon name="search" />Search
        </a>
        <nav aria-label="Pages"><SiteTree pages={contents.pages} current={pageId} /></nav>
      {/if}
    </aside>
  {/if}
  {#if !phone.current || !isOpen}<main>{@render screen()}</main>{/if}
</div>
<Notices />

<style>
  .window {
    height: 100%;
    display: grid;
    grid-template: minmax(0, 1fr) / minmax(0, 1fr);
  }

  .hasSidebar {
    grid-template-columns: 264px minmax(0, 1fr);
  }

  aside {
    background: var(--side);
    display: flex;
    flex-direction: column;
    padding: 10px 8px 8px;
    min-height: 0;
  }

  header {
    display: flex;
    align-items: center;
    height: 34px;
  }

  .name {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 6px 10px;
    font-size: 15px;
    font-weight: 650;
    border-radius: 8px;
  }

  .name:hover {
    background: var(--hover);
  }

  .name span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .search {
    display: flex;
    align-items: center;
    gap: 9px;
    height: 34px;
    flex: none;
    padding: 0 10px;
    margin: 4px 0 8px;
    background: var(--raise);
    border-radius: 8px;
    color: var(--mut);
    font-size: 13.5px;
  }

  .search:hover {
    background: var(--hover);
  }

  nav {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }

  main {
    container: content / inline-size;
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }

  p {
    padding: 24px;
    color: var(--danger);
  }

  @media (max-width: 720px) {
    .hasSidebar {
      grid-template: auto minmax(0, 1fr) / minmax(0, 1fr);
    }

    .hasSidebar:not(:has(main)) {
      grid-template-rows: minmax(0, 1fr);
    }

    aside {
      background: var(--bg);
      padding: 0 8px;
    }

    header {
      height: 56px;
      flex: none;
    }

    .search {
      height: 44px;
      margin: 2px 6px 10px;
      font-size: 15px;
    }
  }
</style>
