<script lang="ts">
  import { parseMarkdown } from '@artefacts/page-format/markdown'

  import PageText from '../../editor/PageText.svelte'
  import { appReferences } from '../../editor/references'
  import type { Source } from '../source.svelte'
  import TextOrSource from './TextOrSource.svelte'

  let { source }: { source: Source } = $props()
</script>

<TextOrSource {source}>
  <div class="scroll">
    <article><PageText page={parseMarkdown(String(source.value))} references={appReferences} /></article>
  </div>
</TextOrSource>

<style>
  .scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }

  article {
    width: 640px;
    max-width: calc(100% - 48px);
    margin: 0 auto;
    padding: 12px 0 60px;
    font-size: 15px;
    line-height: 24px;
  }

  @media (max-width: 720px) {
    article {
      max-width: calc(100% - 36px);
      padding-top: 6px;
    }
  }
</style>
