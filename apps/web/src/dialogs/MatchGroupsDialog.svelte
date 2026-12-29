<script lang="ts">
  import { untrack } from 'svelte'

  import { api, messageOf } from '../lib/api'
  import { dialogs } from '../lib/dialogs.svelte'
  import { library } from '../lib/library.svelte'
  import Dialog from '../lib/ui/Dialog.svelte'
  import Icon from '../lib/ui/Icon.svelte'
  import { iconOf } from '../lib/ui/icons'
  import Select from '../lib/ui/Select.svelte'
  import type { Connection, Group } from '../lib/wire'

  const NONE = ''
  const NEW = 'new'

  let { id }: { id: string } = $props()

  const connection = untrack(() => library.connections?.find((each) => each.id === id))
  const isFirstTime = (connection?.groups ?? []).every((group) => group.groupId === null)

  let chosen = $state(
    Object.fromEntries((connection?.groups ?? []).map((group) => [group.externalId, startOf(group)])),
  )
  let error = $state<string>()
  let isSaving = $state(false)

  const options = $derived([
    ...(library.groups ?? []).map((group) => ({
      value: group.id,
      label: group.name,
      icon: iconOf(group.icon, 'briefcase'),
    })),
    { value: NEW, label: 'New group', icon: 'add' as const },
    { value: NONE, label: 'No access', icon: 'close' as const },
  ])

  function startOf({ groupId, externalName }: Connection['groups'][number]): string {
    const sameName = library.groups?.find((group) => group.name.toLowerCase() === externalName.toLowerCase())

    return groupId ?? (isFirstTime ? (sameName?.id ?? NEW) : NONE)
  }

  async function save(): Promise<void> {
    isSaving = true
    error = undefined

    try {
      for (const group of connection?.groups ?? []) {
        let groupId = chosen[group.externalId] || null

        if (groupId === NEW) {
          const made = await api.post<Group>('/api/groups', { name: group.externalName })
          groupId = made.id
          chosen[group.externalId] = made.id
        }

        if (groupId !== group.groupId) {
          await api.put(`/api/connections/${id}/groups/${encodeURIComponent(group.externalId)}`, { groupId })
        }
      }

      await library.refresh(['groups', 'connections'])
      dialogs.close()
    } catch (problem) {
      error = messageOf(problem)
    } finally {
      isSaving = false
    }
  }
</script>

<Dialog title="Match groups from {connection?.name}" width={520} onclose={dialogs.close}>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  {#if connection?.groups.length}
    <ul>
      {#each connection.groups as group (group.externalId)}
        <li>
          <span class="name">{group.externalName}</span>
          <Icon name="arrow" />
          <Select
            look="field"
            label="Group for {group.externalName}"
            value={chosen[group.externalId] ?? NONE}
            {options}
            onchange={(value) => (chosen[group.externalId] = value)}
          />
        </li>
      {/each}
    </ul>
    <p>Chats in each {connection.name} group get the access of the group you choose.</p>
  {:else}
    <p>{connection?.name} has not sent its groups yet. Add the address and the token in the app first.</p>
  {/if}
  {#snippet actions()}
    <button type="button" class="button" onclick={dialogs.close}>
      {connection?.groups.length ? 'Cancel' : 'Close'}
    </button>
    {#if connection?.groups.length}
      <button type="button" class="button main" aria-busy={isSaving} onclick={save}>Save</button>
    {/if}
  {/snippet}
</Dialog>

<style>
  ul {
    list-style: none;
    padding: 0;
    margin-bottom: 12px;
  }

  li {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 20px 190px;
    gap: 12px;
    align-items: center;
    min-height: 46px;
  }

  li > :global(svg) {
    color: var(--mut);
  }

  .name {
    overflow-wrap: anywhere;
  }

  p {
    font-size: 13px;
    line-height: 19px;
    color: var(--soft);
  }

  .error {
    color: var(--danger);
    margin-bottom: 12px;
  }

  @media (max-width: 720px) {
    li {
      grid-template-columns: minmax(0, 1fr) 16px 164px;
      gap: 8px;
    }
  }
</style>
