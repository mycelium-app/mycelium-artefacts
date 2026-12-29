<script lang="ts">
  import { tick } from 'svelte'

  import { messageOf } from '../lib/api'
  import Icon from '../lib/ui/Icon.svelte'
  import type { Address } from '../lib/wire'

  type Props = { address: Address; onsave: (name: string) => Promise<void>; oncopy: () => void }

  let { address, onsave, oncopy }: Props = $props()

  const id = $props.id()

  let input = $state<HTMLInputElement>()
  let edit = $state<HTMLButtonElement>()
  let isEditing = $state(false)
  let isSaving = $state(false)
  let chosen = $state('')
  let error = $state<string>()

  const host = $derived(new URL(address.url).host)
  const domain = $derived(host.slice(address.name.length))

  async function start(): Promise<void> {
    chosen = address.name
    error = undefined
    isEditing = true
    await tick()
    input?.select()
  }

  async function stop(): Promise<void> {
    isEditing = false
    await tick()
    edit?.focus()
  }

  async function save(event: SubmitEvent): Promise<void> {
    event.preventDefault()

    if (chosen.trim() === address.name) {
      await stop()

      return
    }

    isSaving = true
    error = undefined

    try {
      await onsave(chosen)
      await stop()
    } catch (problem) {
      error = messageOf(problem)
    } finally {
      isSaving = false
    }
  }

  function press(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      void stop()
    }
  }
</script>

{#if isEditing}
  <form onsubmit={save}>
    {#if error}<p id="{id}-error" role="alert">{error}</p>{/if}
    <div class="box">
      <input
        bind:this={input}
        bind:value={chosen}
        aria-label="Address"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        autocomplete="off"
        autocapitalize="none"
        spellcheck="false"
        maxlength="63"
        onkeydown={press}
      />
      <span class="domain">{domain}</span>
    </div>
    <div class="actions">
      <button type="button" class="button" onclick={stop}>Cancel</button>
      <button type="submit" class="button main" aria-busy={isSaving}>Save</button>
    </div>
  </form>
{:else}
  <div class="box">
    <span class="host">{host}</span>
    <button
      bind:this={edit}
      type="button"
      class="icon-button"
      aria-label="Change the address"
      onclick={start}
    >
      <Icon name="edit" size={15} />
    </button>
    <button type="button" class="icon-button" aria-label="Copy link" onclick={oncopy}>
      <Icon name="link" size={15} />
    </button>
  </div>
{/if}

<style>
  .box {
    display: flex;
    align-items: center;
    min-height: 36px;
    padding: 2px 4px 2px 11px;
    background: var(--well);
    border-radius: 9px;
    font-size: 13px;
  }

  .box:focus-within:has(input) {
    outline: 2px solid var(--acc);
  }

  .host {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  form {
    display: grid;
    gap: 9px;
  }

  input {
    flex: 1;
    outline: none;
  }

  .domain {
    color: var(--mut);
    padding-right: 7px;
    max-width: 60%;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }

  p {
    color: var(--danger);
    font-size: 13px;
    line-height: 19px;
  }

  @media (max-width: 720px) {
    .box {
      min-height: 50px;
      font-size: 14px;
    }

    input {
      font-size: 16px;
    }
  }
</style>
