<script lang="ts">
  import { untrack } from 'svelte'

  import { saveCollection } from '../lib/actions.svelte'
  import { dialogs } from '../lib/dialogs.svelte'
  import { library } from '../lib/library.svelte'
  import Dialog from '../lib/ui/Dialog.svelte'
  import Icon from '../lib/ui/Icon.svelte'
  import { COLLECTION_ICONS, COLOURS, iconOf } from '../lib/ui/icons'
  import TextField from '../lib/ui/TextField.svelte'

  let { id }: { id: string | undefined } = $props()

  const collection = untrack(() => library.collection(id ?? null))

  let name = $state(collection?.name ?? '')
  let description = $state(collection?.description ?? '')
  let icon = $state(iconOf(collection?.icon ?? null, 'notebook'))
  let colour = $state(collection?.colour ?? '#a3a7b1')
  let error = $state<string>()

  function save(event: SubmitEvent): void {
    event.preventDefault()

    if (!name.trim()) {
      error = 'Enter a name.'

      return
    }

    void saveCollection(id, { name: name.trim(), description: description.trim(), icon, colour })
    dialogs.close()
  }
</script>

<Dialog title={collection ? `Edit ${collection.name}` : 'New collection'} onclose={dialogs.close}>
  <form id="collection" onsubmit={save}>
    <TextField label="Name" bind:value={name} {error} maxlength={200} />
    <TextField label="Description" bind:value={description} rows={2} maxlength={2000} />
    <fieldset>
      <legend>Icon</legend>
      {#each COLLECTION_ICONS as option (option.name)}
        <label class="choice">
          <input type="radio" name="icon" value={option.name} bind:group={icon} aria-label={option.label} />
          <Icon name={option.name} size={18} colour={icon === option.name ? colour : undefined} />
        </label>
      {/each}
    </fieldset>
    <fieldset>
      <legend>Colour</legend>
      {#each COLOURS as option (option.value)}
        <label class="choice">
          <input
            type="radio"
            name="colour"
            value={option.value}
            bind:group={colour}
            aria-label={option.name}
          />
          <span class="colour" style:background={option.value}></span>
        </label>
      {/each}
    </fieldset>
  </form>
  {#snippet actions()}
    <button type="button" class="button" onclick={dialogs.close}>Cancel</button>
    <button type="submit" form="collection" class="button main">{collection ? 'Save' : 'Create'}</button>
  {/snippet}
</Dialog>

<style>
  form {
    display: grid;
    gap: 16px;
  }

  fieldset {
    border: 0;
    padding: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }

  legend {
    font-size: 13px;
    font-weight: 550;
    margin-bottom: 7px;
  }

  .choice {
    position: relative;
    width: 38px;
    height: 38px;
    display: grid;
    place-items: center;
    border-radius: 9px;
    color: var(--soft);
    cursor: pointer;
  }

  .choice:hover {
    background: var(--pop-hover);
  }

  .choice:has(:checked) {
    background: var(--sel);
  }

  .choice:has(:focus-visible) {
    outline: 2px solid var(--acc);
  }

  input {
    position: absolute;
    inset: 0;
    opacity: 0;
    cursor: pointer;
  }

  .colour {
    width: 18px;
    height: 18px;
    border-radius: 50%;
  }
</style>
