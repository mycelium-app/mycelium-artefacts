<script lang="ts">
  import { parseMarkdown } from '@artefacts/page-format/markdown'
  import { untrack } from 'svelte'

  import type { Heading } from '../editor/headings'
  import PageText from '../editor/PageText.svelte'
  import { api, ApiError, messageOf } from '../lib/api'
  import { editedOf } from '../lib/format'
  import Document from '../screens/Document.svelte'
  import { siteReferences } from './references'
  import { type PageContent, site } from './site.svelte'

  let { id }: { id: string } = $props()

  let page = $state.raw<PageContent>()
  let error = $state<string>()
  let headings = $state.raw<Heading[]>([])

  async function load(): Promise<void> {
    try {
      const found = await api.get<PageContent>(`/_site/pages/${id}`)

      if (JSON.stringify(found) !== JSON.stringify(page)) {
        page = found
      }

      error = undefined
    } catch (problem) {
      page = undefined
      error =
        problem instanceof ApiError && problem.status === 404
          ? 'This page is not here. It may have been moved or deleted.'
          : messageOf(problem)
    }
  }

  $effect(() => {
    void site.changes
    untrack(() => void load())
  })
</script>

<svelte:head>
  {#if page}<title>{page.title}</title>{/if}
</svelte:head>

{#if error}
  <p role="alert">{error}</p>
{:else if page}
  {const shown = $derived(page)}
  <Document {headings}>
    <h1>{shown.title}</h1>
    <div class="by">Edited {editedOf(shown.editedAt)}</div>
    <PageText
      page={parseMarkdown(shown.body)}
      references={siteReferences(shown.references)}
      onheadings={(found) => (headings = found)}
    />
  </Document>
{/if}

<style>
  h1 {
    font-size: 32px;
    line-height: 40px;
    font-weight: 700;
    overflow-wrap: anywhere;
  }

  .by {
    color: var(--mut);
    font-size: 13px;
    margin: 6px 0 20px;
  }

  p {
    padding: 24px;
    color: var(--mut);
  }

  @media (max-width: 720px) {
    h1 {
      font-size: 28px;
      line-height: 36px;
    }
  }
</style>
