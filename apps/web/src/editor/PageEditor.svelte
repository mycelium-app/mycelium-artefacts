<script lang="ts">
  import './page.css'

  import { PAGE_FRAGMENT } from '@artefacts/server/constants'
  import { schema } from '@artefacts/page-format/schema'
  import { dropCursor } from 'prosemirror-dropcursor'
  import { gapCursor } from 'prosemirror-gapcursor'
  import { type Command, EditorState, NodeSelection, Plugin } from 'prosemirror-state'
  import { tableEditing } from 'prosemirror-tables'
  import { Decoration, DecorationSet, EditorView } from 'prosemirror-view'
  import { untrack } from 'svelte'
  import { ySyncPlugin, yUndoPlugin } from 'y-prosemirror'

  import { phone } from '../lib/media.svelte'
  import Icon from '../lib/ui/Icon.svelte'
  import Menu from '../lib/ui/Menu.svelte'
  import { addBlockBelow, deleteBlock, duplicateBlock, editingPlugins, moveBlock } from './commands'
  import { type Heading, headingsOf } from './headings'
  import type { LivePage } from './live-page.svelte'
  import { pageViews } from './node-views'
  import { referenceIn, type References } from './references'
  import SelectedText from './SelectedText.svelte'
  import { type Slash, slashIn } from './slash'
  import SlashMenu from './SlashMenu.svelte'

  type Props = {
    live: LivePage
    isReadOnly: boolean
    references: References
    onheadings: (headings: Heading[]) => void
  }

  let { live, isReadOnly, references, onheadings }: Props = $props()

  let view = $state.raw<EditorView>()
  let slash = $state.raw<Slash>()
  let dismissed = $state<number>()
  let block = $state.raw<{ at: number; top: number }>()
  let menu = $state<SlashMenu>()
  let shownState = $state.raw<EditorState>()
  let selected = $state<SelectedText>()
  let area: HTMLElement

  const hint = new Plugin({
    props: {
      decorations: ({ doc, selection }) => {
        const { $from: caret, empty } = selection
        const isEmptyPage = doc.childCount === 1 && doc.firstChild?.content.size === 0
        const isEmptyLine =
          empty &&
          caret.depth === 1 &&
          caret.parent.type.name === 'paragraph' &&
          caret.parent.content.size === 0

        if (!isEmptyPage && !isEmptyLine) {
          return DecorationSet.empty
        }

        const from = isEmptyPage ? 0 : caret.before()

        return DecorationSet.create(doc, [
          Decoration.node(from, from + 2, { class: 'empty', 'data-hint': 'Write, or type / to insert' }),
        ])
      },
    },
  })

  function follow(shown: EditorView): void {
    shownState = shown.state
    slash = shown.editable ? slashIn(shown.state) : undefined

    if (slash?.from !== dismissed) {
      dismissed = undefined
    }

    onheadings(headingsOf(shown))
  }

  function pasteLink(shown: EditorView, event: ClipboardEvent): boolean {
    const text = event.clipboardData?.getData('text/plain').trim() ?? ''

    if (!/^https?:\/\/\S+$/.test(text) || shown.state.selection.$from.parent.type.spec.code) {
      return false
    }

    const { empty, $from: caret } = shown.state.selection
    const reference = referenceIn(text)
    const known = reference && references(reference)
    const link = schema.marks['link']!
    const { tr } = shown.state

    if (!empty) {
      const { from, to } = shown.state.selection
      shown.dispatch(tr.addMark(from, to, link.create({ href: text })))
    } else if (reference && known && caret.parent.content.size === 0 && caret.depth === 1) {
      const embed = schema.nodes['embed']!.create({ ...reference, title: known.title })
      shown.dispatch(tr.replaceWith(caret.before(), caret.after(), [embed, schema.node('paragraph')]))
    } else {
      const href = reference ? `${reference.kind}:${reference.target}` : text
      shown.dispatch(
        tr.replaceSelectionWith(schema.text(known?.title ?? text, [link.create({ href })]), false),
      )
    }

    return true
  }

  function open(target: HTMLElement): () => void {
    const shown = new EditorView(
      { mount: target },
      {
        state: EditorState.create({
          schema,
          plugins: [
            ySyncPlugin(live.doc.getXmlFragment(PAGE_FRAGMENT)),
            yUndoPlugin(),
            new Plugin({
              props: {
                handleKeyDown: (_, event) =>
                  Boolean(selected?.press(event)) ||
                  Boolean(slash && dismissed === undefined && menu?.press(event)),
              },
            }),
            ...editingPlugins(),
            dropCursor({ color: 'var(--acc)', width: 2 }),
            gapCursor(),
            tableEditing(),
            hint,
            new Plugin({ view: () => ({ update: (changed) => follow(changed) }) }),
          ],
        }),
        editable: () => !isReadOnly && live.isLoaded,
        attributes: {
          class: 'page-text',
          role: 'textbox',
          'aria-multiline': 'true',
          'aria-label': 'Page text',
          spellcheck: 'true',
        },
        handlePaste: pasteLink,
        ...pageViews(references),
      },
    )
    view = shown
    follow(shown)

    return () => {
      view = undefined
      shown.destroy()
    }
  }

  $effect(() => {
    void isReadOnly
    void live.isLoaded
    view?.setProps({})
  })

  export function focus(): void {
    view?.focus()
  }

  function run(command: Command): void {
    if (view) {
      command(view.state, view.dispatch)
      view.focus()
    }
  }

  function findBlock(event: PointerEvent): void {
    if (!view?.editable || phone.current || event.buttons > 0) {
      return
    }

    const inside = event.target instanceof Element ? event.target : null
    const element = inside?.closest('.page-text li, .page-text > *')

    if (!element || !view.dom.contains(element)) {
      return
    }

    const inner = view.state.doc.resolve(view.posAtDOM(element, 0))
    const isItem = element.tagName === 'LI'
    const at = isItem
      ? inner.before(inner.depth - (isTextOf(inner.parent.type.name) ? 1 : 0))
      : blockAt(element)

    if (at === undefined) {
      return
    }

    const line = element.getBoundingClientRect()
    const half = Math.min(parseFloat(getComputedStyle(element).lineHeight) || 24, line.height) / 2
    const inset = element.matches('.note') ? 12 : 0
    block = { at, top: line.top - area.getBoundingClientRect().top + half + inset - 12 }
  }

  function isTextOf(name: string): boolean {
    return name !== 'list_item' && name !== 'task_item'
  }

  function blockAt(element: Element): number | undefined {
    let found: number | undefined
    view?.state.doc.forEach((_, offset) => {
      const shown = view?.nodeDOM(offset)

      if (shown === element || (shown instanceof Element && shown.contains(element))) {
        found = offset
      }
    })

    return found
  }

  function startDrag(event: DragEvent): void {
    if (!view || !block || !event.dataTransfer) {
      return
    }

    const selection = NodeSelection.create(view.state.doc, block.at)
    const dragged = view.nodeDOM(block.at)
    const slice = selection.content()
    view.dispatch(view.state.tr.setSelection(selection))
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', slice.content.textBetween(0, slice.content.size, '\n'))

    if (dragged instanceof Element) {
      event.dataTransfer.setDragImage(dragged, 0, 0)
    }

    view.dragging = { slice, move: true }
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="area" bind:this={area} onpointermove={findBlock}>
  {#if block && view?.editable && !phone.current}
    {const { at, top } = $derived(block)}
    <div class="gutter" style:top="{top}px">
      <button type="button" aria-label="Add a block below" onclick={() => run(addBlockBelow(at))}>
        <Icon name="add" size={17} />
      </button>
      <span
        role="presentation"
        draggable="true"
        ondragstart={startDrag}
        ondragend={() => (block = undefined)}
      >
        <Menu
          label="Move, or open the block menu"
          class="grip"
          align="start"
          items={[
            { label: 'Move up', icon: 'arrow_up', run: () => run(moveBlock(-1, at)) },
            { label: 'Move down', icon: 'arrow_down', run: () => run(moveBlock(1, at)) },
            { label: 'Duplicate', icon: 'copy', run: () => run(duplicateBlock(at)) },
            'separator',
            { label: 'Delete', icon: 'trash', isDanger: true, run: () => run(deleteBlock(at)) },
          ]}
        >
          <Icon name="grip" size={17} />
        </Menu>
      </span>
    </div>
  {/if}
  <SelectedText bind:this={selected} {view} state={shownState}>
    <div {@attach (target) => untrack(() => open(target))}></div>
  </SelectedText>
</div>

{#if view && slash && dismissed === undefined}
  <SlashMenu bind:this={menu} {view} {slash} ondismiss={() => (dismissed = slash?.from)} />
{/if}

<style>
  .area {
    position: relative;
    padding-left: 60px;
    margin-left: -60px;
    padding-bottom: 30vh;
  }

  .gutter {
    position: absolute;
    left: 10px;
    display: flex;
    color: var(--mut);
  }

  .gutter span {
    display: flex;
    cursor: grab;
  }

  .gutter :global(button) {
    padding: 3px;
    border-radius: 5px;
    display: flex;
  }

  .gutter :global(button:hover) {
    background: var(--hover);
    color: var(--fg);
  }

  .gutter :global(.grip) {
    cursor: grab;
  }

  @media (max-width: 720px) {
    .area {
      padding-left: 0;
      margin-left: 0;
    }
  }
</style>
