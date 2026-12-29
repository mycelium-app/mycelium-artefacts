<script lang="ts">
  type Props = {
    title: string
    isReadOnly: boolean
    onsave: (title: string) => void
    onleave: () => void
  }

  let { title, isReadOnly, onsave, onleave }: Props = $props()

  let field = $state<HTMLTextAreaElement>()
  let draft = $state<string>()

  function save(): void {
    const next = (draft ?? '').replace(/\s+/g, ' ').trim()

    if (draft !== undefined && next && next !== title) {
      onsave(next)
    }

    draft = undefined
  }

  function press(event: KeyboardEvent): void {
    if (event.key === 'Enter' || event.key === 'ArrowDown') {
      event.preventDefault()
      onleave()
    } else if (event.key === 'Escape') {
      draft = undefined
      field?.blur()
    }
  }

  function fit(): void {
    if (field) {
      field.style.height = 'auto'
      field.style.height = `${field.scrollHeight}px`
    }
  }

  $effect(() => {
    void (draft ?? title)
    fit()
  })

  $effect(() => {
    if (title === 'Untitled' && !isReadOnly) {
      field?.focus()
      field?.select()
    }
  })
</script>

<svelte:window onresize={fit} />

<h1>
  {#if isReadOnly}
    {title}
  {:else}
    <textarea
      bind:this={field}
      aria-label="Title"
      rows="1"
      maxlength="300"
      value={draft ?? title}
      oninput={(event) => (draft = event.currentTarget.value)}
      onblur={save}
      onkeydown={press}></textarea>
  {/if}
</h1>

<style>
  h1 {
    font-size: 32px;
    line-height: 40px;
    font-weight: 700;
    overflow-wrap: anywhere;
  }

  textarea {
    display: block;
    width: 100%;
    resize: none;
    overflow: hidden;
    outline: none;
  }

  @media (max-width: 720px) {
    h1 {
      font-size: 28px;
      line-height: 36px;
    }
  }
</style>
