<script lang="ts">
  import { untrack } from 'svelte'

  import { createPage, moveArtefact, movePage } from '../lib/actions.svelte'
  import { dialogs } from '../lib/dialogs.svelte'
  import { library } from '../lib/library.svelte'
  import Dialog from '../lib/ui/Dialog.svelte'
  import Field from '../lib/ui/Field.svelte'
  import { iconOf } from '../lib/ui/icons'
  import Select from '../lib/ui/Select.svelte'

  type Props = { kind: 'place-page' | 'place-artefact'; id: string | undefined }

  const TOP = ''

  let { kind, id }: Props = $props()

  const page = untrack(() => (kind === 'place-page' && id ? library.page(id) : undefined))
  const artefact = untrack(() => (kind === 'place-artefact' && id ? library.artefact(id) : undefined))
  const title = page || artefact ? `Move ${(page ?? artefact)?.title}` : 'New page'
  const writable = $derived((library.collections ?? []).filter((collection) => !collection.builtin))

  let collectionId = $state(
    page?.collectionId ??
      artefact?.collectionId ??
      (untrack(() => kind === 'place-page' && writable[0]?.id) || TOP),
  )
  let parentId = $state(page?.parentId ?? TOP)

  const collections = $derived([
    ...(kind === 'place-artefact' ? [{ value: TOP, label: 'No collection' }] : []),
    ...writable.map((collection) => ({
      value: collection.id,
      label: collection.name,
      icon: iconOf(collection.icon, 'notebook'),
      colour: collection.colour,
    })),
  ])
  const parents = $derived([{ value: TOP, label: 'Top of the collection' }, ...pagesBelow(null, '')])

  function pagesBelow(parent: string | null, path: string): { value: string; label: string }[] {
    return library
      .pagesIn(collectionId, parent)
      .filter((each) => each.id !== id)
      .flatMap((each) => [
        { value: each.id, label: `${path}${each.title}` },
        ...pagesBelow(each.id, `${path}${each.title} / `),
      ])
  }

  function save(): void {
    const place = { collectionId, parentId: parentId || null }
    dialogs.close()

    if (artefact) {
      moveArtefact(artefact.id, collectionId || null)
    } else if (page) {
      movePage(page.id, place)
    } else {
      void createPage(place)
    }
  }
</script>

<Dialog {title} onclose={dialogs.close}>
  <div class="fields">
    <Field label="Collection">
      <Select
        look="field"
        label="Collection"
        value={collectionId}
        options={collections}
        onchange={(value) => {
          collectionId = value
          parentId = TOP
        }}
      />
    </Field>
    {#if kind === 'place-page' && parents.length > 1}
      <Field label="Inside">
        <Select
          look="field"
          label="Inside"
          value={parentId}
          options={parents}
          onchange={(value) => (parentId = value)}
        />
      </Field>
    {/if}
  </div>
  {#snippet actions()}
    <button type="button" class="button" onclick={dialogs.close}>Cancel</button>
    <button type="button" class="button main" onclick={save}>{page || artefact ? 'Move' : 'Create'}</button>
  {/snippet}
</Dialog>

<style>
  .fields {
    display: grid;
    gap: 16px;
  }
</style>
