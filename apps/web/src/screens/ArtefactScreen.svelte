<script lang="ts">
  import { untrack } from 'svelte'

  import ChangedMeanwhile from '../artefact/ChangedMeanwhile.svelte'
  import CommentsPanel from '../artefact/CommentsPanel.svelte'
  import KindView from '../artefact/KindView.svelte'
  import { LiveSource, StoredSource } from '../artefact/source.svelte'
  import SuggestedChange from '../artefact/SuggestedChange.svelte'
  import { Suggestions } from '../artefact/suggestions.svelte'
  import { Threads } from '../artefact/threads.svelte'
  import Header from '../frame/Header.svelte'
  import { addressOf, copyText, rename, setDesignSystem, setStar } from '../lib/actions.svelte'
  import { api, messageOf } from '../lib/api'
  import { dialogs } from '../lib/dialogs.svelte'
  import { KINDS } from '../lib/kinds'
  import { library } from '../lib/library.svelte'
  import { phone } from '../lib/media.svelte'
  import { notices } from '../lib/notices.svelte'
  import { Resource } from '../lib/resource.svelte'
  import { router } from '../lib/router.svelte'
  import Icon from '../lib/ui/Icon.svelte'
  import Menu, { type MenuItem } from '../lib/ui/Menu.svelte'
  import type { ArtefactVersion } from '../lib/wire'
  import ShareButton from '../sharing/ShareButton.svelte'
  import Columns from './Columns.svelte'
  import HeaderTitle from './HeaderTitle.svelte'
  import SidePanel from './SidePanel.svelte'
  import StarButton from './StarButton.svelte'
  import VersionList from './VersionList.svelte'
  import VersionRule from './VersionRule.svelte'

  type Panel = 'comments' | 'history' | 'none'

  let { id }: { id: string } = $props()

  const artefact = $derived(library.artefact(id)!)
  const source = untrack(() => new LiveSource(artefact))
  const threads = untrack(() => new Threads('artefact', id))
  const suggestions = untrack(() => new Suggestions('artefact', id))
  const versions = new Resource(
    () => api.get<ArtefactVersion[]>(`/api/artefacts/${id}/versions`),
    (change) => change.type === 'artefact' && change.id === id,
  )

  let view = $state<KindView>()
  let picked = $state<number>()
  let isRestoring = $state(false)

  const kind = $derived(artefact.kind)
  const asked = $derived(router.query.get('panel') as Panel | null)
  const openPanel = $derived(
    asked ??
      (phone.current && kind === 'design' && !router.isBare && !suggestions.first ? 'comments' : 'none'),
  )
  const latest = $derived(versions.value?.[0]?.version)
  const selected = $derived(versions.value?.find(({ version }) => version === picked)?.version ?? latest)
  const older = $derived(
    openPanel === 'history' && selected !== undefined && selected !== latest
      ? new StoredSource(kind, `/api/artefacts/${id}/versions/${selected}`, selected)
      : undefined,
  )
  const systems = $derived((library.artefacts ?? []).filter((each) => each.kind === 'design_system'))
  const canPresent = $derived(kind === 'design' || kind === 'slides')

  function show(next: Panel): void {
    picked = undefined
    router.go(`${addressOf.artefact(id)}?panel=${openPanel === next ? 'none' : next}`, { replace: true })
  }

  async function restore(version: number): Promise<void> {
    isRestoring = true

    try {
      await api.post(`/api/artefacts/${id}/versions/${version}/restore`)
      show('none')
    } catch (error) {
      notices.fail(`The version was not restored. ${messageOf(error)}`, () => void restore(version))
    } finally {
      isRestoring = false
    }
  }

  const items = $derived.by((): MenuItem[] => {
    const onPhone: MenuItem[] = [
      {
        label: artefact.isStarred ? 'Remove star' : 'Star',
        icon: 'star',
        run: () => setStar('artefact', artefact),
      },
      { label: 'Comments', icon: 'comment', run: () => show('comments') },
      { label: 'History', icon: 'clock', run: () => show('history') },
    ]
    const system: MenuItem[] = [
      { heading: 'Design system' },
      ...[{ id: null, title: 'None' }, ...systems].map((each) => ({
        label: each.title,
        ...(each.id === artefact.designSystemId && { icon: 'check' as const }),
        run: () => setDesignSystem(id, each.id),
      })),
      'separator',
    ]

    return [
      ...(canPresent ? [{ label: 'Present', icon: 'play' as const, run: () => view?.present() }] : []),
      ...(phone.current ? onPhone : []),
      { label: 'Move to', icon: 'arrow', run: () => dialogs.open({ kind: 'place-artefact', id }) },
      {
        label: 'Copy link',
        icon: 'link',
        run: () => void copyText(`${location.origin}${addressOf.artefact(id)}`),
      },
      ...(kind === 'typst'
        ? [{ label: 'Download PDF', icon: 'download' as const, run: () => download('typst.pdf') }]
        : []),
      { label: 'Download', icon: 'download', run: () => download('file') },
      'separator',
      ...(kind === 'design' && systems.length > 0 ? system : []),
      {
        label: 'Delete',
        icon: 'trash',
        isDanger: true,
        run: () => dialogs.open({ kind: 'delete', target: 'artefact', id }),
      },
    ]
  })

  function download(path: string): void {
    const link = document.createElement('a')
    link.href = source.view(path)
    link.download = ''
    link.click()
  }

  $effect(() => {
    if (openPanel === 'history') {
      void versions.load()
    }
  })

  $effect(() => {
    if (threads.pendingAnchor && untrack(() => openPanel) !== 'comments') {
      untrack(() => show('comments'))
    }
  })

  $effect(() => () => source.close())
</script>

<svelte:head><title>{artefact.title}</title></svelte:head>

{#snippet toggle(name: Panel, label: string, icon: 'comment' | 'clock')}
  <button
    type="button"
    class="icon-button"
    aria-label={label}
    aria-pressed={openPanel === name}
    onclick={() => show(name)}
  >
    <Icon name={icon} size={17} />
  </button>
{/snippet}

<Columns>
  <Header showsCrumb>
    {#snippet crumb()}
      {#if !phone.current}<Icon name={KINDS[kind].icon} />{/if}
      <HeaderTitle title={artefact.title} onsave={(title) => rename('artefact', id, title)} />
      {#if source.isSlow}
        <span role="status">Saving</span>
      {:else if source.status === 'failed'}
        <span role="status">Not saved</span>
      {/if}
    {/snippet}
    <StarButton isStarred={artefact.isStarred} onclick={() => setStar('artefact', artefact)} />
    {#if !phone.current}
      {@render toggle('comments', 'Comments', 'comment')}
      {@render toggle('history', 'History', 'clock')}
    {/if}
    <ShareButton kind="artefact" {id} name={artefact.title} />
    <Menu label="More for this artefact" {items} width={230}><Icon name="more" size={17} /></Menu>
  </Header>
  {#if older}
    {#key older}<KindView {artefact} source={older} />{/key}
  {:else if source.theirs}
    <ChangedMeanwhile {artefact} {source} />
  {:else if suggestions.first && openPanel !== 'history'}
    {const suggestion = $derived(suggestions.first)}
    {#key suggestion.id}
      <SuggestedChange
        {artefact}
        current={source}
        {suggestion}
        ondecide={(decision) => suggestions.decide(suggestion, decision)}
      />
    {/key}
  {:else}
    <KindView bind:this={view} {artefact} {source} {threads} />
  {/if}
  {#snippet panel()}
    {#if openPanel === 'comments'}
      <CommentsPanel {threads} onclose={() => show('comments')} />
    {:else if openPanel === 'history'}
      <SidePanel title="History" width={270} onclose={() => show('history')}>
        <VersionRule kind="artefact" {id} rule={artefact.versionsToKeep} />
        {#if versions.error}<p class="error" role="alert">{versions.error}</p>{/if}
        <VersionList versions={versions.value ?? []} {selected} onpick={(version) => (picked = version)} />
        {#snippet foot()}
          {#if older && selected}
            {const version = $derived(selected)}
            <button
              type="button"
              class="button main wide"
              aria-busy={isRestoring}
              onclick={() => restore(version)}
            >
              Restore this version
            </button>
          {/if}
        {/snippet}
      </SidePanel>
    {/if}
  {/snippet}
</Columns>

<style>
  .error {
    padding: 0 20px;
  }

  .wide {
    width: 100%;
  }
</style>
