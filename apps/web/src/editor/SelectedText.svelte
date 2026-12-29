<script lang="ts">
  import { type EditorState, TextSelection } from 'prosemirror-state'
  import type { EditorView } from 'prosemirror-view'
  import type { Snippet } from 'svelte'

  import { phone } from '../lib/media.svelte'
  import FormatBar from './FormatBar.svelte'

  type Props = { view: EditorView | undefined; state: EditorState | undefined; children: Snippet }

  let { view, state: shown, children }: Props = $props()

  let area: HTMLElement
  let bar = $state<FormatBar>()
  let isFocused = $state(false)
  let isSelecting = $state(false)
  let withoutBar = $state<string>()

  const key = $derived(`${shown?.selection.from}-${shown?.selection.to}`)
  const hasBar = $derived(
    view?.editable &&
      isFocused &&
      !isSelecting &&
      withoutBar !== key &&
      shown?.selection instanceof TextSelection &&
      !shown.selection.$from.parent.type.spec.code &&
      shown.doc.textBetween(shown.selection.from, shown.selection.to, ' ').trim() !== '',
  )

  export function press(event: KeyboardEvent): boolean {
    if (!bar || (event.key !== 'Escape' && !(event.key === 'F10' && event.altKey))) {
      return false
    }

    if (event.key === 'Escape') {
      withoutBar = key
    } else {
      bar.focus()
    }

    return true
  }
</script>

<svelte:document onpointerup={() => (isSelecting = false)} onpointercancel={() => (isSelecting = false)} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  bind:this={area}
  onpointerdown={({ target }) =>
    (isSelecting = !phone.current && Boolean(view?.dom.contains(target as Node)))}
  onfocusin={() => (isFocused = true)}
  onfocusout={({ relatedTarget }) => (isFocused = area.contains(relatedTarget as Node | null))}
>
  {@render children()}
  {#if view && shown && hasBar}
    <FormatBar bind:this={bar} {view} state={shown} />
  {/if}
</div>
