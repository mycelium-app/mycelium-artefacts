<script lang="ts">
  import { parseMarkdown } from '@artefacts/page-format/markdown'

  import { compare } from '../editor/compare'
  import PageText from '../editor/PageText.svelte'
  import { appReferences } from '../editor/references'
  import { api } from '../lib/api'
  import { Resource } from '../lib/resource.svelte'
  import type { Page, Suggestion } from '../lib/wire'
  import SuggestionCard from './SuggestionCard.svelte'

  type Props = {
    id: string
    title: string
    suggestion: Suggestion
    ondecide: (decision: 'accept' | 'decline') => void
  }

  let { id, title, suggestion, ondecide }: Props = $props()

  const texts = new Resource(
    () =>
      Promise.all([
        api.get<Page>(`/api/pages/${id}`),
        api.get<{ title: string; body: string }>(`/api/suggestions/${suggestion.id}/proposed`),
      ]),
    (change) => change.type === 'page' && change.id === id,
  )
  const compared = $derived.by(() => {
    if (!texts.value) {
      return undefined
    }

    const [now, proposed] = texts.value

    return { ...compare(parseMarkdown(now.body), parseMarkdown(proposed.body)), title: proposed.title }
  })

  void texts.load()
</script>

{#if texts.error}
  <p role="alert">{texts.error}</p>
{:else if compared}
  {#if compared.title !== title}
    <p>New title: <ins>{compared.title}</ins></p>
  {/if}
  <PageText
    page={compared.page}
    marks={compared.marks}
    references={appReferences}
    cardAt={compared.firstChangeEnd ?? 0}
  >
    {#snippet card()}<SuggestionCard {suggestion} {ondecide} />{/snippet}
  </PageText>
{/if}

<style>
  p {
    margin-bottom: 16px;
  }

  ins {
    background: var(--added);
    text-decoration: none;
  }

  [role='alert'] {
    color: var(--danger);
  }
</style>
