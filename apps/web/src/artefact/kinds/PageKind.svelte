<script lang="ts">
  import type { ShownArtefact } from '../../lib/wire'
  import { answerPage } from '../page-bridge'
  import type { Source } from '../source.svelte'
  import TextOrSource from './TextOrSource.svelte'

  let { artefact, source, root }: { artefact: ShownArtefact; source: Source; root: string } = $props()
</script>

<TextOrSource {source}>
  <iframe
    src={source.view('page')}
    title={artefact.title}
    sandbox="allow-scripts allow-forms allow-popups"
    {@attach (frame) => answerPage(frame, root, artefact.id)}
  ></iframe>
</TextOrSource>

<style>
  iframe {
    flex: 1;
    width: 100%;
    min-height: 0;
    border: 0;
    background: #fff;
    color-scheme: normal;
  }
</style>
