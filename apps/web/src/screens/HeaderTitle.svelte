<script lang="ts">
  let { title, onsave }: { title: string; onsave: (title: string) => void } = $props()

  let draft = $state<string>()
  let field: HTMLInputElement

  function save(): void {
    const next = (draft ?? '').trim()

    if (draft !== undefined && next && next !== title) {
      onsave(next)
    }

    draft = undefined
  }

  function press(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      draft = undefined
    }

    if (event.key === 'Escape' || event.key === 'Enter') {
      event.preventDefault()
      field.blur()
    }

    event.stopPropagation()
  }

  $effect(() => {
    if (title === 'Untitled') {
      field.focus()
      field.select()
    }
  })
</script>

<span data-text={draft ?? title}>
  <input
    bind:this={field}
    aria-label="Title"
    maxlength="200"
    value={draft ?? title}
    oninput={(event) => (draft = event.currentTarget.value)}
    onblur={save}
    onkeydown={press}
  />
</span>

<style>
  span {
    display: inline-grid;
    min-width: 0;
    max-width: 100%;
    margin-left: -5px;
    padding: 0 5px;
    border-radius: 5px;
    color: var(--fg);
    font-weight: 550;
  }

  span:hover {
    background: var(--hover);
  }

  span:focus-within {
    outline: 2px solid var(--acc);
  }

  span::after {
    content: attr(data-text);
    visibility: hidden;
    height: 0;
    white-space: pre;
    overflow: hidden;
  }

  input {
    width: 100%;
    font-weight: inherit;
    outline: none;
    text-overflow: ellipsis;
  }

  @media (max-width: 720px) {
    span {
      margin-left: 0;
      font-size: 16px;
      font-weight: 650;
    }
  }
</style>
