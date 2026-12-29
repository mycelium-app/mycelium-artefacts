<script lang="ts">
  import '../../editor/page.css'

  import { EditorState, Plugin, TextSelection } from 'prosemirror-state'
  import { EditorView } from 'prosemirror-view'
  import { untrack } from 'svelte'

  import SelectedText from '../../editor/SelectedText.svelte'
  import type { Source } from '../source.svelte'
  import { type Doc, docOf, docSchema, documentPlugins, nodeOf } from './document'

  let { source }: { source: Source } = $props()

  let view = $state.raw<EditorView>()
  let shownState = $state.raw<EditorState>()
  let selected = $state<SelectedText>()
  let shown: unknown

  function open(target: HTMLElement): () => void {
    shown = source.value
    const opened = new EditorView(
      { mount: target },
      {
        state: EditorState.create({
          schema: docSchema,
          doc: nodeOf(source.value as Doc),
          plugins: [
            new Plugin({ props: { handleKeyDown: (_, event) => Boolean(selected?.press(event)) } }),
            ...documentPlugins(),
          ],
        }),
        editable: () => !source.isReadOnly,
        attributes: {
          class: 'page-text document',
          role: 'textbox',
          'aria-multiline': 'true',
          'aria-readonly': String(source.isReadOnly),
          'aria-label': 'Document text',
        },
        dispatchTransaction(transaction) {
          opened.updateState(opened.state.apply(transaction))
          shownState = opened.state

          if (transaction.docChanged && !transaction.getMeta('theirs')) {
            shown = docOf(opened.state.doc)
            source.edit(shown)
          }
        },
      },
    )
    view = opened
    shownState = opened.state

    return () => opened.destroy()
  }

  $effect(() => {
    const { value } = source

    if (view && value !== shown) {
      const { doc, selection, tr } = view.state
      shown = value
      tr.replaceWith(0, doc.content.size, nodeOf(value as Doc).content)
        .setMeta('theirs', true)
        .setMeta('addToHistory', false)
      const at = tr.doc.resolve(Math.min(selection.from, tr.doc.content.size))
      view.dispatch(tr.setSelection(TextSelection.near(at)))
    }
  })
</script>

<div class="scroll">
  <div class="text">
    <SelectedText bind:this={selected} {view} state={shownState}>
      <div {@attach (target) => untrack(() => open(target))}></div>
    </SelectedText>
  </div>
</div>

<style>
  .scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 10px 24px 30vh;
  }

  .text {
    max-width: 720px;
    margin: 0 auto;
    font-size: 15px;
    line-height: 24px;
  }

  .text :global(.document) {
    counter-reset: item;
  }

  .text :global(.document > :not([data-item='numbered'])) {
    counter-reset: item;
  }

  .text :global(.document > [data-item]) {
    position: relative;
    margin-top: 5px;
    padding-left: 24px;
  }

  .text :global(.document > [data-item]::before) {
    position: absolute;
    left: 6px;
    content: '\2022';
  }

  .text :global(.document > [data-item='numbered']::before) {
    left: 0;
    counter-increment: item;
    content: counter(item) '.';
  }

  @media (max-width: 720px) {
    .scroll {
      padding: 6px 16px 30vh;
    }

    .text {
      font-size: 16px;
    }
  }
</style>
