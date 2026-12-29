<script lang="ts">
  import type { Command, EditorState } from 'prosemirror-state'
  import type { EditorView } from 'prosemirror-view'

  import { phone } from '../lib/media.svelte'
  import { aboveKeyboard, floating } from '../lib/ui/floating'
  import Icon from '../lib/ui/Icon.svelte'
  import Select from '../lib/ui/Select.svelte'
  import Surface from '../lib/ui/Surface.svelte'
  import TextField from '../lib/ui/TextField.svelte'
  import { format, type InlineStyle, linkIn, type TextStyle, textStyleOf } from './commands'

  type Props = { view: EditorView; state: EditorState }

  const styles: { value: TextStyle; label: string }[] = [
    { value: 'text', label: 'Text' },
    { value: 'heading1', label: 'Heading 1' },
    { value: 'heading2', label: 'Heading 2' },
    { value: 'heading3', label: 'Heading 3' },
    { value: 'bullet', label: 'Bulleted list' },
    { value: 'numbered', label: 'Numbered list' },
    { value: 'other', label: 'Other' },
  ]
  const buttons: { style: InlineStyle; label: string; keys: string }[] = [
    { style: 'strong', label: 'Bold', keys: 'Control+B' },
    { style: 'em', label: 'Italic', keys: 'Control+I' },
    { style: 'strike', label: 'Strikethrough', keys: 'Control+Shift+X' },
    { style: 'code', label: 'Code', keys: 'Control+E' },
  ]

  let { view, state: shown }: Props = $props()

  let bar: HTMLElement
  let linkButton = $state<HTMLButtonElement>()
  let isLinking = $state(false)
  let address = $state('')
  let error = $state<string>()

  const range = $derived({ from: shown.selection.from, to: shown.selection.to })
  const style = $derived(textStyleOf(shown))
  const has = (name: string) => shown.doc.rangeHasMark(range.from, range.to, shown.schema.marks[name]!)
  const isOffered = (value: TextStyle) =>
    value === 'other'
      ? style === 'other'
      : value === 'text' || value.startsWith('heading') || value in shown.schema.nodes

  function run(command: Command): void {
    command(view.state, view.dispatch)
    view.focus()
  }

  function selected() {
    const start = view.coordsAtPos(range.from)
    const end = view.coordsAtPos(range.to, -1)
    const isOneLine = Math.abs(start.top - end.top) < 4
    const left = isOneLine ? start.left : view.dom.getBoundingClientRect().left

    return { left, right: end.right, top: start.top, bottom: end.bottom, width: 0 }
  }

  function askAddress(): void {
    address = linkIn(shown) ?? ''
    error = undefined
    isLinking = true
  }

  function saveLink(event: SubmitEvent): void {
    event.preventDefault()
    const href = address.trim()

    if (!href) {
      error = 'Enter an address'

      return
    }

    isLinking = false
    run(format.link(/^([a-z][a-z\d+.-]*:|\/|#)/i.test(href) ? href : `https://${href}`))
  }

  function removeLink(): void {
    isLinking = false
    run(format.link(undefined))
  }

  function press(event: KeyboardEvent): void {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key]

    if (event.key === 'Escape') {
      event.preventDefault()
      view.focus()
    } else if (step && !isLinking) {
      const all = [...bar.querySelectorAll<HTMLElement>(':scope > button')]
      const at = all.indexOf(document.activeElement as HTMLElement)
      event.preventDefault()
      all[(at + step + all.length) % all.length]?.focus()
    }
  }

  export function focus(): void {
    bar.querySelector('button')?.focus()
  }
</script>

<div
  bind:this={bar}
  class="format"
  role="toolbar"
  tabindex="-1"
  aria-label="Format text"
  onkeydown={press}
  onpointerdown={(event) => event.target instanceof HTMLInputElement || event.preventDefault()}
  {@attach phone.current ? aboveKeyboard : floating(selected, 'start', 'above')}
>
  <Select
    label="Text style"
    value={style}
    options={styles.filter(({ value }) => isOffered(value))}
    look="quiet"
    onchange={(value) => run(format.textStyle(value))}
  />
  {#each buttons.filter(({ style: name }) => name in shown.schema.marks) as button (button.style)}
    <button
      type="button"
      class="icon-button {button.style}"
      aria-label={button.label}
      aria-keyshortcuts={button.keys}
      aria-pressed={has(button.style)}
      onclick={() => run(format.inline(button.style))}
    >
      {#if button.style === 'code'}<Icon name="code" size={17} />{:else}{button.label[0]}{/if}
    </button>
  {/each}
  <button
    bind:this={linkButton}
    type="button"
    class="icon-button"
    aria-label="Link"
    aria-haspopup="dialog"
    aria-expanded={isLinking}
    aria-pressed={has('link')}
    onclick={askAddress}
  >
    <Icon name="link" size={17} />
  </button>
  {#if isLinking && linkButton}
    <Surface
      anchor={linkButton}
      role="dialog"
      label="Link"
      width={300}
      align="end"
      onclose={() => (isLinking = false)}
    >
      <form onsubmit={saveLink}>
        <TextField label="Address" bind:value={address} {error} spellcheck={false} />
        <div class="actions">
          {#if has('link')}
            <button type="button" class="button" onclick={removeLink}>Remove link</button>
          {/if}
          <button type="submit" class="button main">Save</button>
        </div>
      </form>
    </Surface>
  {/if}
</div>

<style>
  .format {
    position: fixed;
    inset: auto;
    margin: 0;
    border: 0;
    max-width: 100vw;
    overflow: auto;
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 5px;
    background: var(--pop);
    color: var(--fg);
    border-radius: 10px;
    box-shadow: 0 2px 8px var(--shadow);
    outline: none;
  }

  .icon-button {
    color: var(--fg);
    font-size: 15px;
  }

  .format > .icon-button:is(:hover, [aria-pressed='true'], [aria-expanded='true']) {
    background: var(--pop-hover);
  }

  .strong {
    font-weight: 750;
  }

  .em {
    font-family: Georgia, serif;
    font-style: italic;
  }

  .strike {
    text-decoration: line-through;
  }

  form {
    display: grid;
    gap: 12px;
    padding: 8px;
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }

  @media (max-width: 720px) {
    .format {
      width: 100%;
      justify-content: space-between;
      border-radius: 0;
    }
  }
</style>
