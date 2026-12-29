<script lang="ts">
  import { untrack } from 'svelte'

  import { api, messageOf } from '../lib/api'
  import { dialogs } from '../lib/dialogs.svelte'
  import { library } from '../lib/library.svelte'
  import Dialog from '../lib/ui/Dialog.svelte'
  import TextField from '../lib/ui/TextField.svelte'

  let { id }: { id: string | undefined } = $props()

  const group = untrack(() => library.group(id ?? ''))

  let name = $state(group?.name ?? '')
  let error = $state<string>()
  let isSaving = $state(false)

  async function save(event: SubmitEvent): Promise<void> {
    event.preventDefault()

    if (!name.trim()) {
      error = 'Enter a name.'

      return
    }

    isSaving = true

    try {
      await (id ? api.patch(`/api/groups/${id}`, { name }) : api.post('/api/groups', { name }))
      await library.refresh(['groups'])
      dialogs.close()
    } catch (problem) {
      error = messageOf(problem)
    } finally {
      isSaving = false
    }
  }
</script>

<Dialog title={group ? `Rename ${group.name}` : 'Add a group'} onclose={dialogs.close}>
  <form id="group" onsubmit={save}>
    <TextField label="Name" bind:value={name} {error} maxlength={100} />
  </form>
  {#snippet actions()}
    <button type="button" class="button" onclick={dialogs.close}>Cancel</button>
    <button type="submit" form="group" class="button main" aria-busy={isSaving}>
      {group ? 'Save' : 'Add'}
    </button>
  {/snippet}
</Dialog>
