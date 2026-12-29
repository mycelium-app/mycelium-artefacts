<script lang="ts">
  import { untrack } from 'svelte'

  import { removeGroup } from '../lib/actions.svelte'
  import { dialogs } from '../lib/dialogs.svelte'
  import { library } from '../lib/library.svelte'
  import Dialog from '../lib/ui/Dialog.svelte'
  import Field from '../lib/ui/Field.svelte'
  import { iconOf } from '../lib/ui/icons'
  import Select from '../lib/ui/Select.svelte'

  let { id }: { id: string } = $props()

  const names = new Intl.ListFormat('en-GB')

  const name = untrack(() => library.group(id)?.name ?? '')
  const others = untrack(() => (library.groups ?? []).filter((group) => group.id !== id))
  const apps = untrack(() =>
    (library.connections ?? []).filter((each) => each.groupId === id).map((each) => each.name),
  )
  const things = untrack(() =>
    [count(library.artefacts, 'artefact'), count(library.collections, 'collection')].filter(
      (each) => each !== '',
    ),
  )

  let moveTo = $state(others[0]?.id ?? '')

  const heir = $derived(others.find((group) => group.id === moveTo))

  function count(items: { groupIds: string[] }[] | undefined, noun: string): string {
    const amount = (items ?? []).filter((item) => item.groupIds.includes(id)).length

    return amount ? `${amount} ${noun}${amount === 1 ? '' : 's'}` : ''
  }

  function confirm(): void {
    removeGroup(id, heir?.id)
    dialogs.close()
  }
</script>

<Dialog title="Remove {name}?" width={460} onclose={dialogs.close}>
  <div class="content">
    {#if things.length > 0 && others.length > 0}
      <Field label="Move its {names.format(things)} to">
        <Select
          look="field"
          label="Move to"
          value={moveTo}
          options={[
            ...others.map((group) => ({
              value: group.id,
              label: group.name,
              icon: iconOf(group.icon, 'briefcase'),
            })),
            { value: '', label: 'No group' },
          ]}
          onchange={(value) => (moveTo = value)}
        />
      </Field>
    {/if}
    <p>
      {#if things.length > 0}
        {heir
          ? `Everyone in ${heir.name} can then see and change them.`
          : `Its ${names.format(things)} stay, and only you can open them.`}
      {/if}
      {#if apps.length > 0}
        {names.format(apps)}
        {apps.length === 1
          ? 'loses access until you connect it again.'
          : 'lose access until you connect them again.'}
      {/if}
      {#if things.length === 0 && apps.length === 0}Nothing belongs to it.{/if}
    </p>
  </div>
  {#snippet actions()}
    <button type="button" class="button" onclick={dialogs.close}>Cancel</button>
    <button type="button" class="button destroy" onclick={confirm}>Remove {name}</button>
  {/snippet}
</Dialog>

<style>
  .content {
    display: grid;
    gap: 16px;
  }

  p {
    line-height: 21px;
    color: var(--soft);
  }
</style>
