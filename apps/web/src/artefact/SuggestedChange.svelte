<script lang="ts">
  import { untrack } from 'svelte'

  import type { Artefact, Suggestion } from '../lib/wire'
  import ArtboardPicture from './design/ArtboardPicture.svelte'
  import { changedArtboards } from './design/changes'
  import KindView from './KindView.svelte'
  import SideBySide from './SideBySide.svelte'
  import { type LiveSource, StoredSource } from './source.svelte'
  import SuggestionCard from './SuggestionCard.svelte'

  type Props = {
    artefact: Artefact
    current: LiveSource
    suggestion: Suggestion
    ondecide: (decision: 'accept' | 'decline') => void
  }

  let { artefact, current, suggestion, ondecide }: Props = $props()

  const suggested = untrack(
    () => new StoredSource(artefact.kind, `/api/suggestions/${suggestion.id}/proposed`),
  )
  const base = untrack(
    () =>
      new StoredSource(
        artefact.kind,
        `/api/artefacts/${artefact.id}/versions/${suggestion.baseVersion}`,
        suggestion.baseVersion,
      ),
  )
  const isDesign = $derived(artefact.kind === 'design')
  const artboards = $derived(
    isDesign && base.value !== undefined && suggested.value !== undefined
      ? changedArtboards(base.value, suggested.value)
      : [],
  )
  const frozen = $derived({ ...pick(current), isReadOnly: true })

  function pick(source: LiveSource) {
    return {
      kind: source.kind,
      value: source.value,
      version: source.version,
      view: (path: string) => source.view(path),
      edit: () => undefined,
    }
  }
</script>

{#snippet now()}<KindView {artefact} source={frozen} />{/snippet}
{#snippet proposed()}<KindView {artefact} source={suggested} />{/snippet}

<div class="scroll">
  <div class="ask">
    <SuggestionCard {suggestion} {ondecide} what={artefact.kind === 'file' ? 'a new file' : undefined} />
  </div>
  {#if artboards.length > 0}
    {#each artboards as { id, name, before, after } (id)}
      {#snippet old()}<ArtboardPicture artboard={before} source={base} />{/snippet}
      {#snippet next()}<ArtboardPicture artboard={after} source={suggested} />{/snippet}
      <SideBySide
        left={{ label: name, content: old }}
        right={{ label: `${name}, suggested`, content: next }}
        height={artboards.length > 1 ? 'min(70vh, 620px)' : undefined}
      />
    {/each}
  {:else if !isDesign || suggested.value !== undefined || suggested.error}
    <SideBySide left={{ label: 'Now', content: now }} right={{ label: 'Suggested', content: proposed }} />
  {/if}
</div>

<style>
  .scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
  }

  .ask {
    flex: none;
    padding: 14px 24px 16px;
  }

  @media (max-width: 720px) {
    .ask {
      padding: 6px 14px 14px;
    }
  }
</style>
