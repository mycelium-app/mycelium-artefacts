<script lang="ts">
  import Dialogs from './dialogs/Dialogs.svelte'
  import Sidebar from './frame/Sidebar.svelte'
  import { appearance } from './lib/appearance'
  import { library } from './lib/library.svelte'
  import { phone } from './lib/media.svelte'
  import { router } from './lib/router.svelte'
  import Notices from './lib/ui/Notices.svelte'
  import ArtefactScreen from './screens/ArtefactScreen.svelte'
  import CollectionScreen from './screens/CollectionScreen.svelte'
  import ConsentScreen from './screens/ConsentScreen.svelte'
  import ImportScreen from './screens/ImportScreen.svelte'
  import LibraryScreen from './screens/LibraryScreen.svelte'
  import Missing from './screens/Missing.svelte'
  import PageScreen from './screens/PageScreen.svelte'
  import SearchScreen from './screens/SearchScreen.svelte'
  import SettingsScreen from './screens/SettingsScreen.svelte'
  import StarredScreen from './screens/StarredScreen.svelte'

  const route = $derived(router.path.split('/'))
  const section = $derived(route[1] ?? '')
  const id = $derived(route[2] ?? '')
  const isHome = $derived(router.path === '/')

  $effect(() => {
    if (library.settings) {
      appearance.choose(library.settings.appearance)
    }
  })

  void library.start()
</script>

{#snippet screen()}
  {#if section === '' || (section === 'artefacts' && !id)}
    <LibraryScreen scope="all" />
  {:else if section === 'artefacts' && library.artefact(id)}
    {#key id}<ArtefactScreen {id} />{/key}
  {:else if section === 'yours' || section === 'public'}
    <LibraryScreen scope={section} />
  {:else if section === 'starred'}
    <StarredScreen />
  {:else if section === 'search'}
    <SearchScreen />
  {:else if section === 'settings' && !id}
    <SettingsScreen />
  {:else if section === 'import' && !id && library.settings?.canImport}
    <ImportScreen />
  {:else if section === 'collections' && library.collection(id)}
    {#key id}<CollectionScreen {id} />{/key}
  {:else if section === 'pages' && library.page(id)}
    {#key id}<PageScreen {id} />{/key}
  {:else}
    <Missing />
  {/if}
{/snippet}

{#if library.error}
  <main class="failed">
    <h1>Artefacts did not open</h1>
    <p role="alert">{library.error}</p>
    <button type="button" class="button main" onclick={() => library.start()}>Try again</button>
  </main>
{:else if library.isLoaded && section === 'oauth'}
  <ConsentScreen />
{:else if library.isLoaded}
  <div class={['window', router.isBare && 'bare']}>
    {#if !router.isBare && (!phone.current || isHome)}
      <aside aria-label="Artefacts"><Sidebar /></aside>
    {/if}
    {#if router.isBare || !phone.current || !isHome}
      <main>{@render screen()}</main>
    {/if}
  </div>
  <Dialogs />
{/if}
<Notices />

<style>
  .window {
    height: 100%;
    display: grid;
    grid-template: minmax(0, 1fr) / 264px minmax(0, 1fr);
  }

  .bare {
    grid-template-columns: minmax(0, 1fr);
  }

  aside {
    background: var(--side);
    display: flex;
    flex-direction: column;
    padding: 10px 8px 8px;
    min-height: 0;
  }

  main {
    container: content / inline-size;
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }

  .failed {
    height: 100%;
    align-items: center;
    justify-content: center;
    gap: 14px;
    padding: 24px;
  }

  .failed h1 {
    font-size: 20px;
    line-height: 28px;
  }

  @media (max-width: 720px) {
    .window {
      grid-template-columns: minmax(0, 1fr);
    }

    aside {
      background: var(--bg);
      padding: 0;
    }
  }
</style>
