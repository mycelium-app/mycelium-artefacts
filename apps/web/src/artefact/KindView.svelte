<script lang="ts" module>
  export type Shows = { present?: () => void }
</script>

<script lang="ts">
  import type { ShownArtefact } from '../lib/wire'
  import DashboardKind from './kinds/DashboardKind.svelte'
  import DesignKind from './kinds/DesignKind.svelte'
  import DesignSystemKind from './kinds/DesignSystemKind.svelte'
  import DocumentKind from './kinds/DocumentKind.svelte'
  import DrawingKind from './kinds/DrawingKind.svelte'
  import FileKind from './kinds/FileKind.svelte'
  import MarkdownKind from './kinds/MarkdownKind.svelte'
  import MotionKind from './kinds/MotionKind.svelte'
  import PageKind from './kinds/PageKind.svelte'
  import SlidesKind from './kinds/SlidesKind.svelte'
  import TypstKind from './kinds/TypstKind.svelte'
  import type { Source } from './source.svelte'
  import type { Threads } from './threads.svelte'

  type Props = {
    artefact: ShownArtefact
    source: Source & { error?: string | undefined }
    threads?: Threads | undefined
    root?: string
  }

  let { artefact, source, threads, root = '/api/artefacts' }: Props = $props()

  let shown = $state<Shows>()

  export function present(): void {
    shown?.present?.()
  }
</script>

{#if source.error}
  <p role="alert">{source.error}</p>
{:else if source.value !== undefined}
  {#if artefact.kind === 'design'}
    <DesignKind bind:this={shown} {source} {threads} />
  {:else if artefact.kind === 'page'}
    <PageKind {artefact} {source} {root} />
  {:else if artefact.kind === 'markdown'}
    <MarkdownKind {source} />
  {:else if artefact.kind === 'drawing'}
    <DrawingKind {source} />
  {:else if artefact.kind === 'typst'}
    <TypstKind {source} />
  {:else if artefact.kind === 'doc'}
    <DocumentKind {source} />
  {:else if artefact.kind === 'slides'}
    <SlidesKind bind:this={shown} {source} />
  {:else if artefact.kind === 'dashboard'}
    <DashboardKind {artefact} {source} />
  {:else if artefact.kind === 'motion'}
    <MotionKind {source} />
  {:else if artefact.kind === 'design_system'}
    <DesignSystemKind {artefact} {source} />
  {:else}
    <FileKind {artefact} {source} />
  {/if}
{/if}

<style>
  p {
    padding: 8px 24px;
    color: var(--danger);
  }
</style>
