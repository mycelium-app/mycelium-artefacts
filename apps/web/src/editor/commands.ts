import { schema } from '@artefacts/page-format/schema'
import { baseKeymap, chainCommands, exitCode, setBlockType, toggleMark, wrapIn } from 'prosemirror-commands'
import {
  ellipsis,
  InputRule,
  inputRules,
  textblockTypeInputRule,
  wrappingInputRule,
} from 'prosemirror-inputrules'
import { keymap } from 'prosemirror-keymap'
import type { MarkType, Node, NodeType } from 'prosemirror-model'
import { liftListItem, sinkListItem, splitListItem, wrapInList } from 'prosemirror-schema-list'
import { type Command, type EditorState, NodeSelection, type Plugin, TextSelection } from 'prosemirror-state'
import { goToNextCell } from 'prosemirror-tables'
import { redo, undo } from 'y-prosemirror'

const { nodes, marks } = schema

function typeOf(name: string): NodeType {
  const type = nodes[name]

  if (!type) {
    throw new Error(`The page format has no ${name}.`)
  }

  return type
}

function markOf(name: string): MarkType {
  const type = marks[name]

  if (!type) {
    throw new Error(`The page format has no ${name}.`)
  }

  return type
}

function insertBlock(make: () => Node): Command {
  return (state, dispatch) => {
    const { $from } = state.selection
    const block = make()
    const isEmpty = $from.parent.isTextblock && $from.parent.content.size === 0
    const start = isEmpty ? $from.before() : $from.after()
    const end = isEmpty ? $from.after() : start
    const $place = state.doc.resolve(start)

    if (!$place.parent.canReplaceWith($place.index(), $place.index(), block.type)) {
      return false
    }

    if (dispatch) {
      const transaction = state.tr.replaceWith(start, end, block)
      const after = start + block.nodeSize

      if (block.isAtom && !transaction.doc.resolve(after).nodeAfter) {
        transaction.insert(after, typeOf('paragraph').create())
      }

      const inside = block.isAtom ? after : start
      dispatch(
        transaction.setSelection(TextSelection.near(transaction.doc.resolve(inside + 1))).scrollIntoView(),
      )
    }

    return true
  }
}

function emptyTable(): Node {
  const row = (cell: string) =>
    typeOf('table_row').create(
      null,
      Array.from({ length: 3 }, () => typeOf(cell).create()),
    )

  return typeOf('table').create(null, [row('table_header'), row('table_cell'), row('table_cell')])
}

export const insert = {
  heading: setBlockType(typeOf('heading'), { level: 2 }),
  tasks: wrapInList(typeOf('task_list')),
  bullets: wrapInList(typeOf('bullet_list')),
  table: insertBlock(emptyTable),
  note: wrapIn(typeOf('note'), { kind: 'warning' }),
  code: setBlockType(typeOf('code_block')),
  embed: (target: string, title: string) =>
    insertBlock(() => typeOf('embed').create({ kind: 'artefact', target, title })),
  pageLink:
    (target: string, title: string): Command =>
    (state, dispatch) => {
      const text = schema.text(title, [markOf('link').create({ href: `page:${target}` })])
      dispatch?.(state.tr.replaceSelectionWith(text, false).insertText(' ').scrollIntoView())

      return true
    },
}

export type InlineStyle = 'strong' | 'em' | 'strike' | 'code'
export type TextStyle = 'text' | 'heading1' | 'heading2' | 'heading3' | 'bullet' | 'numbered' | 'other'

const HEADING_LEVELS: Partial<Record<TextStyle, number>> = { heading1: 1, heading2: 2, heading3: 3 }

export function textStyleOf({ selection }: EditorState): TextStyle {
  const { type, attrs } = selection.$from.parent

  if (type.name === 'paragraph') {
    return 'text'
  }

  if (type.name === 'bullet' || type.name === 'numbered') {
    return type.name
  }

  return type.name === 'heading' && attrs['level'] <= 3 ? (`heading${attrs['level']}` as TextStyle) : 'other'
}

export function linkIn({ doc, schema: { marks }, selection }: EditorState): string | undefined {
  let href: string | undefined
  doc.nodesBetween(selection.from, selection.to, (node) => {
    href ??= marks['link']!.isInSet(node.marks)?.attrs['href'] as string | undefined
  })

  return href
}

export const format = {
  inline:
    (style: InlineStyle): Command =>
    (state, dispatch) =>
      toggleMark(state.schema.marks[style]!)(state, dispatch),
  textStyle:
    (style: TextStyle): Command =>
    (state, dispatch) => {
      const level = HEADING_LEVELS[style]
      const { nodes: types } = state.schema
      const type = level ? types['heading'] : (types[style] ?? types['paragraph'])

      return setBlockType(type!, level ? { level } : null)(state, dispatch)
    },
  link:
    (href: string | undefined): Command =>
    ({ schema: { marks: types }, selection: { from, to }, tr }, dispatch) => {
      const link = types['link']!
      tr.removeMark(from, to, link)
      dispatch?.(href ? tr.addMark(from, to, link.create({ href })) : tr)

      return true
    },
}

function onEachItem(make: (type: NodeType) => Command): Command {
  return chainCommands(make(typeOf('task_item')), make(typeOf('list_item')))
}

const splitTask: Command = (state, dispatch) =>
  splitListItem(typeOf('task_item'), { checked: false })(state, dispatch)

const lineBreak = chainCommands(exitCode, (state, dispatch) => {
  dispatch?.(state.tr.replaceSelectionWith(typeOf('hard_break').create()).scrollIntoView())

  return true
})

function leaveNote(): Command {
  return (state, dispatch) => {
    const { $from, empty } = state.selection
    const isLastEmptyLine =
      empty &&
      $from.depth > 1 &&
      $from.parent.content.size === 0 &&
      ['note', 'blockquote'].includes($from.node(-1).type.name) &&
      $from.index(-1) === $from.node(-1).childCount - 1 &&
      $from.node(-1).childCount > 1

    if (!isLastEmptyLine) {
      return false
    }

    if (dispatch) {
      const after = $from.after(-1)
      const transaction = state.tr.insert(after, typeOf('paragraph').create())
      transaction.setSelection(TextSelection.create(transaction.doc, after + 1))
      dispatch(transaction.delete($from.before(), $from.after()).scrollIntoView())
    }

    return true
  }
}

function markRule(pattern: RegExp, name: string): InputRule {
  return new InputRule(pattern, (state, match, start, end) => {
    const [whole, text = ''] = match
    const opening = start + whole.search(/\S/)
    const from = start + whole.indexOf(text)
    const type = markOf(name)

    return state.tr
      .delete(from + text.length, end)
      .delete(opening, from)
      .addMark(opening, opening + text.length, type.create())
      .removeStoredMark(type)
  })
}

const linkRule = new InputRule(/\[([^\]]+)\]\(([^)\s]+)\)$/, (state, [, text = '', href], start, end) =>
  state.tr.replaceWith(start, end, schema.text(text, [markOf('link').create({ href })])),
)

const ruleRule = new InputRule(/^---$/, (state, _, start) => {
  const $start = state.doc.resolve(start)

  return state.tr
    .replaceWith($start.before(), $start.after(), [
      typeOf('horizontal_rule').create(),
      typeOf('paragraph').create(),
    ])
    .scrollIntoView()
})

const rules = inputRules({
  rules: [
    ellipsis,
    ruleRule,
    linkRule,
    textblockTypeInputRule(/^(#{1,6})\s$/, typeOf('heading'), ([, hashes = '']) => ({
      level: hashes.length,
    })),
    textblockTypeInputRule(/^```(\w*)\s$/, typeOf('code_block'), ([, language]) => ({
      language: language ?? '',
    })),
    wrappingInputRule(/^\s*>\s$/, typeOf('blockquote')),
    wrappingInputRule(/^\s*\[([ x]?)\]\s$/, typeOf('task_list')),
    wrappingInputRule(/^\s*[-*+]\s$/, typeOf('bullet_list')),
    wrappingInputRule(
      /^(\d+)\.\s$/,
      typeOf('ordered_list'),
      ([, order]) => ({ order: Number(order) }),
      ([, order], list) => list.childCount + Number(list.attrs['order']) === Number(order),
    ),
    markRule(/(?:^|\s)\*\*([^*\s](?:[^*]*[^*\s])?)\*\*$/, 'strong'),
    markRule(/(?:^|\s)\*([^*\s](?:[^*]*[^*\s])?)\*$/, 'em'),
    markRule(/(?:^|\s)`([^`]+)`$/, 'code'),
    markRule(/(?:^|\s)~~([^~]+)~~$/, 'strike'),
  ],
})

function blockAround(state: EditorState): number | undefined {
  const { $from } = state.selection

  if (state.selection instanceof NodeSelection) {
    return $from.pos
  }

  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const isItem = ['list_item', 'task_item'].includes($from.node(depth).type.name)

    if (isItem || depth === 1) {
      return $from.before(depth)
    }
  }

  return undefined
}

export function moveBlock(step: 1 | -1, at?: number): Command {
  return (state, dispatch) => {
    const position = at ?? blockAround(state)
    const $block = position === undefined ? undefined : state.doc.resolve(position)
    const block = $block?.nodeAfter
    const neighbour = step === 1 ? $block?.parent.maybeChild($block.index() + 1) : $block?.nodeBefore

    if (position === undefined || !block || !neighbour) {
      return false
    }

    if (dispatch) {
      const target = step === 1 ? position + neighbour.nodeSize : position - neighbour.nodeSize
      const transaction = state.tr.delete(position, position + block.nodeSize).insert(target, block)
      const offset = Math.max(1, Math.min(state.selection.from - position, block.nodeSize - 1))
      transaction.setSelection(TextSelection.near(transaction.doc.resolve(target + offset)))
      dispatch(transaction.scrollIntoView())
    }

    return true
  }
}

export function duplicateBlock(at: number): Command {
  return (state, dispatch) => {
    const block = state.doc.nodeAt(at)

    if (!block) {
      return false
    }

    dispatch?.(state.tr.insert(at + block.nodeSize, block).scrollIntoView())

    return true
  }
}

export function deleteBlock(at: number): Command {
  return (state, dispatch) => {
    const $block = state.doc.resolve(at)
    const block = $block.nodeAfter

    if (!block) {
      return false
    }

    const isOnlyChild = $block.parent.childCount === 1
    const isWholePage = isOnlyChild && $block.depth === 0
    const from = isOnlyChild && !isWholePage ? $block.before() : at
    const end = isOnlyChild && !isWholePage ? $block.after() : at + block.nodeSize
    const leavesPageEmpty = from === 0 && end === state.doc.content.size
    dispatch?.(
      leavesPageEmpty
        ? state.tr.replaceWith(from, end, typeOf('paragraph').create())
        : state.tr.delete(from, end),
    )

    return true
  }
}

export function addBlockBelow(at: number): Command {
  return (state, dispatch) => {
    const $block = state.doc.resolve(at)
    const outer = $block.depth === 0 ? at : $block.before(1)
    const after = outer + (state.doc.nodeAt(outer)?.nodeSize ?? 0)

    if (dispatch) {
      const transaction = state.tr.insert(after, typeOf('paragraph').create())
      transaction.setSelection(TextSelection.create(transaction.doc, after + 1)).insertText('/')
      dispatch(transaction.scrollIntoView())
    }

    return true
  }
}

export function editingPlugins(): Plugin[] {
  return [
    rules,
    keymap({
      'Mod-z': undo,
      'Mod-y': redo,
      'Mod-Shift-z': redo,
      'Mod-b': format.inline('strong'),
      'Mod-i': format.inline('em'),
      'Mod-e': format.inline('code'),
      'Mod-Shift-x': format.inline('strike'),
      'Mod-Alt-0': format.textStyle('text'),
      'Mod-Alt-1': format.textStyle('heading1'),
      'Mod-Alt-2': format.textStyle('heading2'),
      'Mod-Alt-3': format.textStyle('heading3'),
      'Alt-Shift-ArrowUp': moveBlock(-1),
      'Alt-Shift-ArrowDown': moveBlock(1),
      'Shift-Enter': lineBreak,
      'Mod-Enter': lineBreak,
      Enter: chainCommands(splitTask, splitListItem(typeOf('list_item')), leaveNote()),
      Tab: chainCommands(goToNextCell(1), onEachItem(sinkListItem)),
      'Shift-Tab': chainCommands(goToNextCell(-1), onEachItem(liftListItem)),
    }),
    keymap(baseKeymap),
  ]
}
