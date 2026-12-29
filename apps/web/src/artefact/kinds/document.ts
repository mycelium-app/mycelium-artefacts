import { baseKeymap, chainCommands, setBlockType, splitBlockAs } from 'prosemirror-commands'
import { history, redo, undo } from 'prosemirror-history'
import { inputRules, textblockTypeInputRule } from 'prosemirror-inputrules'
import { keymap } from 'prosemirror-keymap'
import { type Mark, type Node, type NodeSpec, Schema } from 'prosemirror-model'
import type { Command, Plugin } from 'prosemirror-state'

import { format } from '../../editor/commands'

type BlockType = 'paragraph' | 'heading1' | 'heading2' | 'heading3' | 'bullet' | 'numbered'
type Span = { text: string; bold?: boolean; italic?: boolean; link?: string }
export type Doc = { blocks: { type: BlockType; spans: Span[] }[] }

const item = (kind: string): NodeSpec => ({
  content: 'text*',
  group: 'block',
  parseDOM: [{ tag: `p[data-item=${kind}]` }, { tag: kind === 'bullet' ? 'ul > li' : 'ol > li' }],
  toDOM: () => ['p', { 'data-item': kind }, 0],
})

export const docSchema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { content: 'text*', group: 'block', parseDOM: [{ tag: 'p' }], toDOM: () => ['p', 0] },
    heading: {
      content: 'text*',
      group: 'block',
      defining: true,
      attrs: { level: { default: 1 } },
      parseDOM: [1, 2, 3, 4, 5, 6].map((level) => ({
        tag: `h${level}`,
        attrs: { level: Math.min(level, 3) },
      })),
      toDOM: ({ attrs }) => [`h${attrs['level']}`, 0],
    },
    bullet: item('bullet'),
    numbered: item('numbered'),
    text: {},
  },
  marks: {
    link: {
      attrs: { href: {} },
      inclusive: false,
      parseDOM: [{ tag: 'a[href]', getAttrs: (element) => ({ href: element.getAttribute('href') }) }],
      toDOM: ({ attrs }) => ['a', { href: attrs['href'] as string, rel: 'noopener noreferrer' }, 0],
    },
    strong: { parseDOM: [{ tag: 'strong' }, { tag: 'b' }], toDOM: () => ['strong', 0] },
    em: { parseDOM: [{ tag: 'em' }, { tag: 'i' }], toDOM: () => ['em', 0] },
  },
})

function textOf(span: unknown): Node[] {
  const { text, bold, italic, link } = (typeof span === 'string' ? { text: span } : span) as Partial<Span>
  const { marks } = docSchema
  const applied: Mark[] = [
    ...(link ? [marks.link.create({ href: link })] : []),
    ...(bold ? [marks.strong.create()] : []),
    ...(italic ? [marks.em.create()] : []),
  ]

  return text ? [docSchema.text(String(text), applied)] : []
}

export function nodeOf({ blocks }: Doc): Node {
  const { nodes } = docSchema
  const made = blocks.map(({ type, spans }) => {
    const level = Number(/^heading(\d)$/.exec(type)?.[1] ?? 0)
    const content = spans.flatMap(textOf)

    return level ? nodes.heading.create({ level }, content) : docSchema.node(type, null, content)
  })

  return nodes.doc.create(null, made.length > 0 ? made : [nodes.paragraph.create()])
}

export function docOf(node: Node): Doc {
  return {
    blocks: node.children.map((block) => ({
      type: (block.type.name === 'heading' ? `heading${block.attrs['level']}` : block.type.name) as BlockType,
      spans: block.children.map(({ text = '', marks }) => {
        const has = (name: string) => marks.find(({ type }) => type.name === name)
        const link = has('link')

        return {
          text,
          ...(has('strong') && { bold: true }),
          ...(has('em') && { italic: true }),
          ...(link && { link: String(link.attrs['href']) }),
        }
      }),
    })),
  }
}

const isItem = (node: Node) => node.type.name === 'bullet' || node.type.name === 'numbered'

const continueList: Command = (state, dispatch, view) => {
  const { parent } = state.selection.$from

  if (!isItem(parent)) {
    return false
  }

  return parent.content.size === 0
    ? setBlockType(docSchema.nodes.paragraph)(state, dispatch, view)
    : splitBlockAs(() => ({ type: parent.type }))(state, dispatch, view)
}

const leaveList: Command = (state, dispatch, view) => {
  const { $from, empty } = state.selection

  return (
    empty &&
    $from.parentOffset === 0 &&
    isItem($from.parent) &&
    setBlockType(docSchema.nodes.paragraph)(state, dispatch, view)
  )
}

const lineBreak: Command = (state, dispatch) => {
  dispatch?.(state.tr.insertText('\n').scrollIntoView())

  return true
}

export function documentPlugins(): Plugin[] {
  const { nodes } = docSchema

  return [
    history(),
    inputRules({
      rules: [
        textblockTypeInputRule(/^(#{1,3})\s$/, nodes.heading, ([, hashes = '']) => ({
          level: hashes.length,
        })),
        textblockTypeInputRule(/^\s*[-*+]\s$/, nodes.bullet),
        textblockTypeInputRule(/^\d+\.\s$/, nodes.numbered),
      ],
    }),
    keymap({
      'Mod-z': undo,
      'Mod-y': redo,
      'Mod-Shift-z': redo,
      'Mod-b': format.inline('strong'),
      'Mod-i': format.inline('em'),
      'Mod-Alt-0': format.textStyle('text'),
      'Mod-Alt-1': format.textStyle('heading1'),
      'Mod-Alt-2': format.textStyle('heading2'),
      'Mod-Alt-3': format.textStyle('heading3'),
      'Shift-Enter': lineBreak,
      Enter: chainCommands(continueList, baseKeymap['Enter']!),
      Backspace: chainCommands(leaveList, baseKeymap['Backspace']!),
    }),
    keymap(baseKeymap),
  ]
}
