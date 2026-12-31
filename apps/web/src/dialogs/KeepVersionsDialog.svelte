<script lang="ts">
  import { onMount } from 'svelte'

  import { saveGeneralVersionsToKeep, saveOwnVersionsToKeep } from '../lib/actions.svelte'
  import { api, messageOf } from '../lib/api'
  import { dialogs } from '../lib/dialogs.svelte'
  import { library } from '../lib/library.svelte'
  import Dialog from '../lib/ui/Dialog.svelte'
  import { deletedText, titleOf } from '../lib/versions'
  import type { RuleCount, VersionRule } from '../lib/wire'

  type Props = {
    place: 'settings' | 'artefact' | 'page'
    id?: string
    rule: VersionRule | null
  }

  let { place, id, rule }: Props = $props()

  const general = $derived(library.settings?.versionsToKeep ?? 'all')
  const wanted = $derived(rule ?? general)
  const path = $derived(
    place === 'settings'
      ? '/api/settings/versions-to-keep/older'
      : `/api/${place === 'artefact' ? 'artefacts' : 'pages'}/${id}/versions-to-keep/older`,
  )

  let count = $state.raw<RuleCount>()
  let error = $state<string>()
  let isOpen = true

  function save(isConfirmed = false): void {
    if (place === 'settings') {
      saveGeneralVersionsToKeep(wanted, isConfirmed)
    } else if (id) {
      saveOwnVersionsToKeep(place, id, rule, isConfirmed)
    }

    dialogs.close()
  }

  async function weigh(): Promise<void> {
    error = undefined

    try {
      const found = await api.get<RuleCount>(`${path}?rule=${wanted}`)

      if (!isOpen) {
        return
      }

      if (found.versions === 0) {
        save()

        return
      }

      count = found
    } catch (failure) {
      error = messageOf(failure)
    }
  }

  onMount(() => {
    void weigh()

    return () => {
      isOpen = false
    }
  })
</script>

<Dialog title={titleOf(wanted)} onclose={dialogs.close}>
  {#if error}
    <p role="alert">{error}</p>
  {:else if count}
    <p>{deletedText(count.versions, count.items, place)}</p>
  {:else}
    <p>Counting older versions.</p>
  {/if}
  {#snippet actions()}
    <button type="button" class="button" onclick={dialogs.close}>Cancel</button>
    {#if error}
      <button type="button" class="button main" onclick={weigh}>Try again</button>
    {:else}
      <button
        type="button"
        class="button destroy"
        aria-busy={count === undefined}
        onclick={() => count && save(true)}
      >
        Delete older versions
      </button>
    {/if}
  {/snippet}
</Dialog>
