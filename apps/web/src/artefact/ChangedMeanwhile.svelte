<script lang="ts">
  import { parseMarkdown } from '@artefacts/page-format/markdown'

  import { additions } from '../editor/compare'
  import PageText from '../editor/PageText.svelte'
  import { appReferences } from '../editor/references'
  import { addressOf } from '../lib/actions.svelte'
  import { whenOf } from '../lib/format'
  import { library } from '../lib/library.svelte'
  import { notices } from '../lib/notices.svelte'
  import { router } from '../lib/router.svelte'
  import type { Artefact } from '../lib/wire'
  import AskCard from './AskCard.svelte'
  import KindView from './KindView.svelte'
  import SideBySide from './SideBySide.svelte'
  import { type LiveSource, StoredSource } from './source.svelte'

  let { artefact, source }: { artefact: Artefact; source: LiveSource } = $props()

  let isBusy = $state(false)

  const version = $derived(source.theirs!.version)
  const author = $derived(version.authorKind === 'person' ? 'You' : version.authorName)
  const where = $derived(version.authorKind === 'person' ? ' in another window' : '')
  const stored = $derived(
    new StoredSource(
      artefact.kind,
      `/api/artefacts/${artefact.id}/versions/${version.version}`,
      version.version,
    ),
  )
  const mine = $derived({
    kind: source.kind,
    isReadOnly: true,
    value: source.value,
    version: source.version,
    view: (path: string) => source.view(path),
    edit: () => undefined,
  })
  const texts = $derived.by(() => {
    if (artefact.kind !== 'markdown') {
      return undefined
    }

    const [left, right] = [parseMarkdown(String(source.theirs!.value)), parseMarkdown(String(source.value))]

    return { theirs: additions(right, left), mine: additions(left, right) }
  })

  async function keepCopy(): Promise<void> {
    isBusy = true
    const copy = await source.keepCopy(artefact)
    isBusy = false

    if (copy) {
      await library.refresh(['artefacts'])
      notices.say('Saved as a copy.', { label: 'Open', run: () => router.go(addressOf.artefact(copy.id)) })
    }
  }
</script>

{#snippet theirSide()}
  {#if texts}
    <div class="text"><PageText {...texts.theirs} references={appReferences} /></div>
  {:else}
    <KindView {artefact} source={stored} />
  {/if}
{/snippet}
{#snippet mySide()}
  {#if texts}
    <div class="text"><PageText {...texts.mine} references={appReferences} /></div>
  {:else}
    <KindView {artefact} source={mine} />
  {/if}
{/snippet}

<div class="scroll">
  <div class="ask">
    <AskCard title="This changed while you were editing" at={version.createdAt} icon="info">
      <p>
        {author} saved a new version{where}. Yours is not saved yet. Both stay in the history if you save
        yours.
      </p>
      {#snippet actions()}
        <button type="button" class="button" onclick={() => source.discard()}>Discard mine</button>
        <button type="button" class="button" aria-busy={isBusy} onclick={keepCopy}>
          Save mine as a copy
        </button>
        <button type="button" class="button main" onclick={() => source.keepMine()}>Save mine</button>
      {/snippet}
    </AskCard>
  </div>
  <SideBySide
    left={{ label: `${author}, ${whenOf(version.createdAt)}`, content: theirSide }}
    right={{ label: 'Yours, not saved', content: mySide }}
  />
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

  .text {
    flex: 1;
    overflow-y: auto;
    padding: 22px 26px;
    font-size: 14.5px;
    line-height: 23px;
  }

  @media (max-width: 720px) {
    .ask {
      padding: 6px 14px 14px;
    }
  }
</style>
