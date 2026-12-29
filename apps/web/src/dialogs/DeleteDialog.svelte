<script lang="ts">
  import { untrack } from 'svelte'

  import { addressOf, remove } from '../lib/actions.svelte'
  import { dialogs } from '../lib/dialogs.svelte'
  import { library } from '../lib/library.svelte'
  import Dialog from '../lib/ui/Dialog.svelte'
  import type { TargetKind } from '../lib/wire'

  let { target, id }: { target: TargetKind; id: string } = $props()

  const item = untrack(() => ({
    title: library.page(id)?.title ?? library.artefact(id)?.title ?? library.collection(id)?.name ?? '',
    leaveTo: library.page(id)?.collectionId,
  }))
  const inside = untrack(() => countInside(id))
  const warning = {
    artefact: 'Its versions and comments are deleted too. You cannot undo this.',
    page:
      inside > 0
        ? `The ${inside === 1 ? 'page' : `${inside} pages`} inside it, with their versions and comments, are deleted too. You cannot undo this.`
        : 'Its versions and comments are deleted too. You cannot undo this.',
    collection:
      'Every page in it is deleted too, with its versions and comments. Its artefacts stay in All artefacts. You cannot undo this.',
  }

  function countInside(parentId: string): number {
    return (library.pages ?? [])
      .filter((page) => page.parentId === parentId)
      .reduce((count, page) => count + 1 + countInside(page.id), 0)
  }

  function confirm(): void {
    remove(target, id, item.leaveTo ? addressOf.collection(item.leaveTo) : '/artefacts')
    dialogs.close()
  }
</script>

<Dialog title="Delete {item.title}?" onclose={dialogs.close}>
  <p>{warning[target]}</p>
  {#snippet actions()}
    <button type="button" class="button" onclick={dialogs.close}>Cancel</button>
    <button type="button" class="button danger" onclick={confirm}>Delete</button>
  {/snippet}
</Dialog>
