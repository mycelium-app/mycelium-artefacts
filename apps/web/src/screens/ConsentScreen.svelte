<script lang="ts">
  import type { AuthorizationDetails } from '@artefacts/server/oauth/oauth.schemas'

  import Brand from '../frame/Brand.svelte'
  import { api, messageOf } from '../lib/api'
  import { library } from '../lib/library.svelte'
  import { router } from '../lib/router.svelte'
  import Field from '../lib/ui/Field.svelte'
  import { iconOf } from '../lib/ui/icons'
  import Select from '../lib/ui/Select.svelte'

  let details = $state.raw<AuthorizationDetails>()
  let groupId = $state<string>()
  let refusal = $state<string>()
  let error = $state<string>()
  let busy = $state<'allow' | 'cancel'>()

  const request = Object.fromEntries(router.query)
  const groups = $derived(
    (library.groups ?? []).map((group) => ({
      value: group.id,
      label: group.name,
      icon: iconOf(group.icon, 'briefcase'),
    })),
  )
  const isPerson = $derived(details?.actsAs === 'person')
  const reach = $derived(isPerson ? 'you' : (library.group(groupId ?? '')?.name ?? 'the group'))

  async function load(): Promise<void> {
    try {
      const found = await api.get<AuthorizationDetails>(`/api/oauth/authorization?${router.query}`)
      groupId = found.groupId ?? library.groups?.[0]?.id
      details = found
    } catch (problem) {
      refusal = messageOf(problem)
    }
  }

  async function answer(allow: boolean): Promise<void> {
    if (allow && !isPerson && !groupId) {
      error = 'Add a group in Settings first, then connect the app again.'

      return
    }

    busy = allow ? 'allow' : 'cancel'
    error = undefined

    try {
      const { address } = await api.post<{ address: string }>('/api/oauth/authorization', {
        request,
        allow,
        groupId: isPerson ? null : groupId,
      })
      location.assign(address)
    } catch (problem) {
      error = messageOf(problem)
      busy = undefined
    }
  }

  void load()
</script>

<svelte:head><title>Connect an app</title></svelte:head>

<main>
  <div class="card">
    <div class="brand"><Brand />Artefacts</div>
    {#if refusal}
      <h1>This app cannot connect</h1>
      <p role="alert">{refusal}</p>
    {:else if details}
      <h1>Let {details.appName} use your artefacts?</h1>
      {#if !isPerson && groups.length > 0}
        <Field label="Group">
          <Select
            look="field"
            label="Group"
            value={groupId ?? ''}
            options={groups}
            onchange={(value) => (groupId = value)}
          />
        </Field>
      {/if}
      <p>
        It can see and change everything {reach} can.
        {#if details.forAllGroups}Its agents see only what you give them access to.{/if}
        You can disconnect it in Settings.
      </p>
      <p class="small">Signed in as {library.person?.name}. You go back to {details.returnsTo}.</p>
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <div class="actions">
        <button type="button" class="button" aria-busy={busy === 'cancel'} onclick={() => answer(false)}>
          Cancel
        </button>
        <button type="button" class="button main" aria-busy={busy === 'allow'} onclick={() => answer(true)}>
          Allow
        </button>
      </div>
    {/if}
  </div>
</main>

<style>
  main {
    height: 100%;
    overflow-y: auto;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-content: safe center;
    justify-items: center;
    padding: 16px;
  }

  .card {
    width: 480px;
    max-width: 100%;
    background: var(--raise);
    border-radius: 14px;
    padding: 24px;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 18px;
  }

  .brand {
    display: flex;
    align-items: center;
    gap: 9px;
    font-size: 15px;
    font-weight: 650;
  }

  h1 {
    font-size: 20px;
    line-height: 27px;
    font-weight: 650;
    overflow-wrap: anywhere;
  }

  p {
    line-height: 21px;
    color: var(--soft);
    overflow-wrap: anywhere;
  }

  .small {
    font-size: 13px;
    line-height: 19px;
    color: var(--mut);
  }

  .error {
    color: var(--danger);
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }

  @media (max-width: 720px) {
    .card {
      padding: 20px 18px;
    }
  }
</style>
