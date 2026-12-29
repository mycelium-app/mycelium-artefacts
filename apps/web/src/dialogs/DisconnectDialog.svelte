<script lang="ts">
  import { untrack } from 'svelte'

  import { disconnect } from '../lib/actions.svelte'
  import { dialogs } from '../lib/dialogs.svelte'
  import { library } from '../lib/library.svelte'
  import Dialog from '../lib/ui/Dialog.svelte'

  let { id }: { id: string } = $props()

  const name = untrack(() => library.connections?.find((each) => each.id === id)?.name ?? '')

  function confirm(): void {
    disconnect(id)
    dialogs.close()
  }
</script>

<Dialog title="Disconnect {name}?" onclose={dialogs.close}>
  <p>It loses access at once, until you connect it again. What it made stays.</p>
  {#snippet actions()}
    <button type="button" class="button" onclick={dialogs.close}>Cancel</button>
    <button type="button" class="button destroy" onclick={confirm}>Disconnect</button>
  {/snippet}
</Dialog>
