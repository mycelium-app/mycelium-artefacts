<script lang="ts">
  import type { SiteArtefact } from '@artefacts/server/sites/sites.service'
  import { untrack } from 'svelte'

  import KindView from '../artefact/KindView.svelte'
  import { StoredSource } from '../artefact/source.svelte'
  import { api, ApiError, messageOf } from '../lib/api'
  import type { Wire } from '../lib/wire'
  import { viewsOf } from './references'
  import { site } from './site.svelte'

  type Props = { artefact?: Wire<SiteArtefact>; id?: string }

  let { artefact: given, id = given?.id }: Props = $props()

  let artefact = $state.raw(untrack(() => given))
  let error = $state<string>()

  const version = $derived(artefact?.latestVersion)
  const source = $derived(
    artefact && version ? new StoredSource(artefact.kind, viewsOf(artefact.id, version), version) : undefined,
  )

  async function load(): Promise<void> {
    try {
      artefact = await api.get<Wire<SiteArtefact>>(`/_site/artefacts/${id}`)
      error = undefined
    } catch (problem) {
      artefact = undefined
      error =
        problem instanceof ApiError && problem.status === 404
          ? 'This is not here. It may have been deleted or made private.'
          : messageOf(problem)
    }
  }

  $effect(() => {
    void site.changes

    if (!given) {
      untrack(() => void load())
    }
  })
</script>

<svelte:head>
  {#if artefact}<title>{artefact.title}</title>{/if}
</svelte:head>

{#if error}
  <p role="alert">{error}</p>
{:else if artefact && source}
  {#key version}
    <div class={['view', { padded: artefact.kind !== 'page' && artefact.kind !== 'design' }]}>
      <KindView {artefact} {source} root="/_site/artefacts" />
    </div>
  {/key}
{/if}

<style>
  .view {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }

  .padded {
    padding-top: 20px;
  }

  p {
    padding: 24px;
    color: var(--mut);
  }
</style>
