<script lang="ts">
  import './page.css'

  import type { Node } from 'prosemirror-model'
  import { EditorState } from 'prosemirror-state'
  import { Decoration, DecorationSet, EditorView } from 'prosemirror-view'
  import { type Snippet, untrack } from 'svelte'

  import type { Mark } from './compare'
  import { type Heading, headingsOf } from './headings'
  import { pageViews } from './node-views'
  import type { References } from './references'

  type Props = {
    page: Node
    references: References
    marks?: Mark[]
    cardAt?: number | undefined
    card?: Snippet
    onheadings?: (headings: Heading[]) => void
  }

  let { page, references, marks = [], cardAt, card, onheadings }: Props = $props()

  let holder = $state<HTMLElement>()

  function show(target: HTMLElement): () => void {
    const decorations = marks.map(({ from, to, kind, isBlock }) =>
      isBlock ? Decoration.node(from, to, { class: kind }) : Decoration.inline(from, to, { class: kind }),
    )

    if (cardAt !== undefined && holder) {
      decorations.push(Decoration.widget(cardAt, holder, { side: 1, ignoreSelection: true }))
    }

    const set = DecorationSet.create(page, decorations)
    const view = untrack(
      () =>
        new EditorView(
          { mount: target },
          {
            state: EditorState.create({ doc: page }),
            editable: () => false,
            decorations: () => set,
            attributes: { class: 'page-text', role: 'document', 'aria-label': 'Page text' },
            ...pageViews(references),
          },
        ),
    )

    untrack(() => onheadings?.(headingsOf(view)))

    return () => view.destroy()
  }
</script>

{#if card}
  <div hidden><div bind:this={holder} class="card">{@render card()}</div></div>
{/if}
{#key page}<div {@attach show}></div>{/key}

<style>
  .card {
    white-space: normal;
  }
</style>
