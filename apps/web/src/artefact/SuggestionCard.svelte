<script lang="ts">
  import type { Suggestion } from '../lib/wire'
  import AskCard from './AskCard.svelte'

  type Props = {
    suggestion: Suggestion
    what?: string
    ondecide: (decision: 'accept' | 'decline') => void
  }

  let { suggestion, what = 'a change', ondecide }: Props = $props()
</script>

<AskCard
  title="{suggestion.authorName} suggests {what}"
  at={suggestion.createdAt}
  icon="app"
  isAgent={suggestion.authorKind === 'agent'}
>
  {#if suggestion.reason}<p>{suggestion.reason}</p>{/if}
  {#snippet actions()}
    <button type="button" class="button main" onclick={() => ondecide('accept')}>Accept</button>
    <button type="button" class="button" onclick={() => ondecide('decline')}>Decline</button>
  {/snippet}
</AskCard>

<style>
  p {
    overflow-wrap: anywhere;
  }
</style>
