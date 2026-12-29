<script lang="ts">
  import { sizeOf } from '../../lib/format'
  import Icon from '../../lib/ui/Icon.svelte'
  import type { ShownArtefact } from '../../lib/wire'
  import type { Source } from '../source.svelte'

  let { artefact, source }: { artefact: ShownArtefact; source: Source } = $props()

  const file = $derived(source.view('file'))
  const isImage = $derived(/^image\/(?!svg)/.test(artefact.mediaType))
</script>

{#if artefact.mediaType === 'application/pdf'}
  <iframe src="/pdfjs/web/viewer.html?file={encodeURIComponent(file)}&save=1" title={artefact.title}></iframe>
{:else if isImage}
  <div class="image"><img src={file} alt={artefact.title} /></div>
{:else}
  <div class="unknown">
    <Icon name="file" size={40} />
    <b>{artefact.title}</b>
    <span>{sizeOf(artefact.size)}</span>
    <a class="button main" href={file} download={artefact.title}><Icon name="download" />Download</a>
  </div>
{/if}

<style>
  iframe {
    flex: 1;
    width: 100%;
    border: 0;
  }

  .image {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 0 24px 24px;
  }

  img {
    display: block;
    max-width: 100%;
    margin: 0 auto;
  }

  .unknown {
    flex: 1;
    display: grid;
    place-content: center;
    justify-items: center;
    gap: 6px;
    padding: 24px;
    text-align: center;
    overflow-wrap: anywhere;
  }

  .unknown > :global(svg),
  span {
    color: var(--mut);
  }

  .button {
    margin-top: 12px;
  }
</style>
