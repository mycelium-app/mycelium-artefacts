<script lang="ts">
  import { dialogs } from '../lib/dialogs.svelte'
  import CollectionDialog from './CollectionDialog.svelte'
  import ConnectDialog from './ConnectDialog.svelte'
  import DeleteDialog from './DeleteDialog.svelte'
  import DisconnectDialog from './DisconnectDialog.svelte'
  import GroupDialog from './GroupDialog.svelte'
  import KeepVersionsDialog from './KeepVersionsDialog.svelte'
  import MatchGroupsDialog from './MatchGroupsDialog.svelte'
  import PlaceDialog from './PlaceDialog.svelte'
  import RemoveGroupDialog from './RemoveGroupDialog.svelte'
</script>

{#if dialogs.current}
  {const dialog = $derived(dialogs.current)}
  {#key dialog}
    {#if dialog.kind === 'collection'}
      <CollectionDialog id={dialog.id} />
    {:else if dialog.kind === 'delete'}
      <DeleteDialog target={dialog.target} id={dialog.id} />
    {:else if dialog.kind === 'group'}
      <GroupDialog id={dialog.id} />
    {:else if dialog.kind === 'remove-group'}
      <RemoveGroupDialog id={dialog.id} />
    {:else if dialog.kind === 'connect'}
      <ConnectDialog />
    {:else if dialog.kind === 'match-groups'}
      <MatchGroupsDialog id={dialog.id} />
    {:else if dialog.kind === 'disconnect'}
      <DisconnectDialog id={dialog.id} />
    {:else if dialog.kind === 'keep-versions'}
      {#if dialog.place === 'settings'}
        <KeepVersionsDialog place="settings" rule={dialog.rule} />
      {:else}
        <KeepVersionsDialog place={dialog.place} id={dialog.id} rule={dialog.rule} />
      {/if}
    {:else}
      <PlaceDialog kind={dialog.kind} id={dialog.id} />
    {/if}
  {/key}
{/if}
