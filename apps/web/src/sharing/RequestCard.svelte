<script lang="ts">
  import AskCard from '../artefact/AskCard.svelte'
  import { addressOf, decideRequest } from '../lib/actions.svelte'
  import { LEVEL_VERBS } from '../lib/levels'
  import { library } from '../lib/library.svelte'
  import { router } from '../lib/router.svelte'
  import SplitButton from '../lib/ui/SplitButton.svelte'
  import type { AccessRequest } from '../lib/wire'

  let { request }: { request: AccessRequest } = $props()

  const names = new Intl.ListFormat('en-GB')

  const LOWER = {
    edit: ['suggest', 'view'],
    suggest: ['view'],
    view: [],
  } as const

  const asked = $derived(request.level === 'none' ? 'view' : request.level)
  const who = $derived(request.reader.kind === 'group' ? request.readerName : request.requestedBy)
  const holder = $derived(
    library.artefact(request.target.id) ??
      library.collection(library.page(request.target.id)?.collectionId ?? request.target.id),
  )
  const groups = $derived(
    (holder?.groupIds ?? []).map((id) => library.group(id)?.name).filter((name) => name !== undefined),
  )
</script>

<AskCard
  title={request.requestedBy}
  from={request.reader.kind === 'group' ? request.readerName : undefined}
  at={request.createdAt}
  icon="app"
  isAgent
>
  <p>
    Wants to {LEVEL_VERBS[asked]}
    <a href={router.to(addressOf[request.target.kind](request.target.id))}>
      {request.target.title}
    </a>{groups.length > 0 ? `, which belongs to ${names.format(groups)}` : ''}. {request.reader.kind ===
    'group'
      ? `Every chat in ${request.readerName} gets the same access.`
      : 'Only this chat gets the access.'}
  </p>
  <p class="reason">{request.reason}</p>
  {#snippet actions()}
    <SplitButton
      label="Let {who} {asked === 'suggest' ? 'suggest changes' : LEVEL_VERBS[asked]}"
      othersLabel="Other access"
      others={LOWER[asked].map((level) => ({
        label: level === 'suggest' ? `Let ${who} suggest changes` : `Let ${who} open it`,
        run: () => decideRequest(request, { decision: 'allow', level }),
      }))}
      onclick={() => decideRequest(request, { decision: 'allow', level: asked })}
    />
    <button type="button" class="button" onclick={() => decideRequest(request, { decision: 'decline' })}>
      Deny
    </button>
  {/snippet}
</AskCard>

<style>
  p {
    overflow-wrap: anywhere;
  }

  a {
    color: var(--acc);
    text-decoration: underline;
    text-underline-offset: 3px;
  }

  .reason {
    color: var(--soft);
  }
</style>
