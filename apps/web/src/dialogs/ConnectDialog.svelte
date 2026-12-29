<script lang="ts">
  import { untrack } from 'svelte'

  import { ApiError, api, messageOf } from '../lib/api'
  import { dialogs } from '../lib/dialogs.svelte'
  import { library } from '../lib/library.svelte'
  import CopyField from '../lib/ui/CopyField.svelte'
  import Dialog from '../lib/ui/Dialog.svelte'
  import Field from '../lib/ui/Field.svelte'
  import { iconOf } from '../lib/ui/icons'
  import Select from '../lib/ui/Select.svelte'
  import TextField from '../lib/ui/TextField.svelte'
  import type { Connection } from '../lib/wire'

  const ALL = 'all'
  const KEY = /^(?:ed25519:)?([\w-]{43})$/
  const address = `${location.origin}/mcp`

  let name = $state('')
  let groupId = $state(untrack(() => library.groups?.[0]?.id ?? ALL))
  let network = $state('')
  let key = $state('')
  let errors = $state.raw<{ name?: string; network?: string; key?: string }>({})
  let error = $state<string>()
  let isSaving = $state(false)
  let token = $state<string>()

  const groups = $derived([
    ...(library.groups ?? []).map((group) => ({
      value: group.id,
      label: group.name,
      icon: iconOf(group.icon, 'briefcase'),
    })),
    { value: ALL, label: 'All groups', icon: 'all_groups' as const },
  ])
  const isForAll = $derived(groupId === ALL)

  async function connect(event: SubmitEvent): Promise<void> {
    event.preventDefault()
    const x = KEY.exec(key.trim())?.[1]
    errors = {
      ...(!name.trim() && { name: 'Enter a name.' }),
      ...(isForAll && !network.trim() && { network: "Enter the app's network ID." }),
      ...(isForAll &&
        !x && {
          key: key.trim()
            ? 'Public key must start with ed25519: and have 43 characters after it.'
            : "Enter the app's public key.",
        }),
    }

    if (Object.keys(errors).length > 0) {
      return
    }

    isSaving = true
    error = undefined

    try {
      const made = await api.post<Connection & { token: string | null }>('/api/connections', {
        name,
        ...(isForAll
          ? { access: 'all_groups', network, publicKey: { kty: 'OKP', crv: 'Ed25519', x } }
          : { access: 'group', groupId, waitsForSignIn: true }),
      })
      await library.refresh(['connections'])

      if (made.token) {
        token = made.token
      } else {
        dialogs.close()
      }
    } catch (problem) {
      error = problem instanceof ApiError ? problem.message : messageOf(problem)
    } finally {
      isSaving = false
    }
  }
</script>

{#if token}
  <Dialog title="{name.trim()} is connected" width={460} onclose={dialogs.close}>
    <div class="fields">
      <CopyField label="Address" value={address} />
      <CopyField label="Token" value={token} />
      <p>Add both in the app now. The token is not shown again.</p>
    </div>
    {#snippet actions()}
      <button type="button" class="button main" onclick={dialogs.close}>Done</button>
    {/snippet}
  </Dialog>
{:else}
  <Dialog title="Connect an app" width={460} onclose={dialogs.close}>
    <form id="connect" class="fields" onsubmit={connect}>
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <TextField label="Name" bind:value={name} error={errors.name} maxlength={100} />
      <Field label="Group">
        <Select
          look="field"
          label="Group"
          value={groupId}
          options={groups}
          onchange={(value) => (groupId = value)}
        />
      </Field>
      {#if isForAll}
        <TextField
          label="Network ID"
          bind:value={network}
          error={errors.network}
          maxlength={200}
          spellcheck={false}
        />
        <TextField
          label="Public key"
          bind:value={key}
          error={errors.key}
          maxlength={100}
          spellcheck={false}
        />
        <p>Copy both from Network in Runtime's settings. The app can then act for every group.</p>
      {:else}
        <CopyField label="Address" value={address} />
        <p>Add this address in the app, then sign in there to finish.</p>
      {/if}
    </form>
    {#snippet actions()}
      <button type="button" class="button" onclick={dialogs.close}>Cancel</button>
      <button type="submit" form="connect" class="button main" aria-busy={isSaving}>Connect</button>
    {/snippet}
  </Dialog>
{/if}

<style>
  .fields {
    display: grid;
    gap: 16px;
  }

  p {
    font-size: 13px;
    line-height: 19px;
    color: var(--soft);
  }

  .error {
    color: var(--danger);
  }
</style>
