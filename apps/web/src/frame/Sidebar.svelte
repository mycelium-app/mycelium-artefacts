<script lang="ts">
  import { dialogs } from '../lib/dialogs.svelte'
  import { library } from '../lib/library.svelte'
  import { phone } from '../lib/media.svelte'
  import { newItems } from '../lib/new-items'
  import { router } from '../lib/router.svelte'
  import Icon from '../lib/ui/Icon.svelte'
  import type { IconName } from '../lib/ui/icons'
  import Menu from '../lib/ui/Menu.svelte'
  import Brand from './Brand.svelte'
  import PageTree from './PageTree.svelte'

  const links: { path: string; label: string; icon: IconName }[] = [
    { path: '/artefacts', label: 'All artefacts', icon: 'design' },
    { path: '/yours', label: 'Yours', icon: 'person' },
    { path: '/public', label: 'Public', icon: 'globe' },
    { path: '/starred', label: 'Starred', icon: 'star' },
  ]

  const current = $derived(router.path === '/' && !phone.current ? '/artefacts' : router.path)
</script>

{#snippet link({ path, label, icon }: { path: string; label: string; icon: IconName })}
  <a class="link" href={router.to(path)} aria-current={current === path ? 'page' : undefined}>
    <Icon name={icon} />{label}
  </a>
{/snippet}

<header>
  {#if phone.current}
    <h1>Artefacts</h1>
  {:else}
    <a class="brand" href={router.to('/')}><Brand />Artefacts</a>
  {/if}
  <Menu label="New page or artefact" items={newItems()} width={220}><Icon name="add" size={18} /></Menu>
  {#if phone.current}
    <a class="icon-button" href={router.to('/settings')} aria-label="Settings">
      <Icon name="settings" size={18} />
    </a>
  {/if}
</header>

<a class="search" href={router.to('/search')} aria-current={current === '/search' ? 'page' : undefined}>
  <Icon name="search" />Search
</a>

<nav aria-label="Artefacts">
  <h2 id="sidebar-artefacts">Artefacts</h2>
  <ul aria-labelledby="sidebar-artefacts">
    {#each links as item (item.path)}<li>{@render link(item)}</li>{/each}
  </ul>
  <h2>Pages</h2>
  {#if library.collections?.length}
    <PageTree />
  {:else}
    <button type="button" class="link" onclick={() => dialogs.open({ kind: 'collection' })}>
      <Icon name="add" />New collection
    </button>
  {/if}
</nav>

{#if !phone.current}
  <div class="foot">{@render link({ path: '/settings', label: 'Settings', icon: 'settings' })}</div>
{/if}

<style>
  header {
    display: flex;
    align-items: center;
    height: 34px;
    padding: 0 4px 0 8px;
  }

  .brand,
  h1 {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 9px;
    font-weight: 650;
    font-size: 15px;
  }

  .search {
    display: flex;
    align-items: center;
    gap: 9px;
    height: 34px;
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

  h2 {
    font-size: 12px;
    line-height: 16px;
    font-weight: 600;
    color: var(--mut);
    padding: 18px 8px 5px;
  }

  h2:first-child {
    padding-top: 6px;
  }

  ul {
    list-style: none;
    padding: 0;
  }

  .link {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 9px;
    height: 31px;
    padding: 0 8px;
    border-radius: 7px;
    color: var(--soft);
    font-size: 13.5px;
  }

  .link:hover {
    background: var(--hover);
  }

  .link[aria-current] {
    background: var(--sel);
    color: var(--fg);
    font-weight: 600;
  }

  .link :global(svg) {
    color: var(--mut);
  }

  .foot {
    padding-top: 8px;
  }

  .foot .link {
    font-size: 14px;
    height: 32px;
    gap: 8px;
    color: var(--mut);
  }

  @media (max-width: 720px) {
    header {
      height: 56px;
      padding: 0 6px 0 16px;
    }

    h1 {
      font-size: 18px;
    }

    .search {
      height: 44px;
      margin: 2px 14px 10px;
      font-size: 15px;
    }

    nav {
      padding: 0 8px;
    }

    .link {
      height: 44px;
      font-size: 15px;
      border-radius: 9px;
    }
  }
</style>
