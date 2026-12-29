import { type NodeSpec, Schema } from 'prosemirror-model'
import { tableNodes } from 'prosemirror-tables'

export const NOTE_KINDS = ['note', 'tip', 'important', 'warning', 'caution'] as const
export const EMBED_KINDS = ['page', 'artefact'] as const

export type NoteKind = (typeof NOTE_KINDS)[number]
export type EmbedKind = (typeof EMBED_KINDS)[number]

const listItem: NodeSpec = { content: 'paragraph block*', defining: true }

const { table, table_row, table_cell, table_header } = tableNodes({
  tableGroup: 'block',
  cellContent: 'inline*',
  cellAttributes: {
    align: {
      default: null,
      getFromDOM: (cell) => cell.style.textAlign || null,
      setDOMAttr: (value, attrs) => {
        if (value) {
          attrs['style'] = `text-align: ${String(value)}`
        }
      },
    },
  },
})

export const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { content: 'inline*', group: 'block', parseDOM: [{ tag: 'p' }], toDOM: () => ['p', 0] },
    heading: {
      attrs: { level: { default: 2, validate: 'number' } },
      content: 'inline*',
      group: 'block',
      defining: true,
      parseDOM: [1, 2, 3, 4, 5, 6].map((level) => ({ tag: `h${level}`, attrs: { level } })),
      toDOM: (node) => [`h${node.attrs['level']}`, 0],
    },
    blockquote: {
      content: 'block+',
      group: 'block',
      defining: true,
      parseDOM: [{ tag: 'blockquote' }],
      toDOM: () => ['blockquote', 0],
    },
    note: {
      attrs: { kind: { default: 'note', validate: 'string' } },
      content: 'block+',
      group: 'block',
      defining: true,
      parseDOM: [{ tag: 'aside[data-note]', getAttrs: (dom) => ({ kind: dom.getAttribute('data-note') }) }],
      toDOM: (node) => ['aside', { 'data-note': node.attrs['kind'] }, 0],
    },
    code_block: {
      attrs: { language: { default: '', validate: 'string' } },
      content: 'text*',
      marks: '',
      group: 'block',
      code: true,
      defining: true,
      parseDOM: [
        {
          tag: 'pre',
          preserveWhitespace: 'full',
          getAttrs: (dom) => ({ language: dom.getAttribute('data-language') ?? '' }),
        },
      ],
      toDOM: (node) => ['pre', { 'data-language': node.attrs['language'] }, ['code', 0]],
    },
    horizontal_rule: { group: 'block', parseDOM: [{ tag: 'hr' }], toDOM: () => ['hr'] },
    embed: {
      attrs: {
        kind: { validate: 'string' },
        target: { validate: 'string' },
        artboard: { default: null, validate: 'string|null' },
        title: { default: '', validate: 'string' },
      },
      group: 'block',
      atom: true,
      draggable: true,
      parseDOM: [
        {
          tag: 'div[data-embed]',
          getAttrs: (dom) => ({
            kind: dom.getAttribute('data-embed'),
            target: dom.getAttribute('data-target'),
            artboard: dom.getAttribute('data-artboard'),
            title: dom.textContent,
          }),
        },
      ],
      toDOM: ({ attrs }) => [
        'div',
        { 'data-embed': attrs['kind'], 'data-target': attrs['target'], 'data-artboard': attrs['artboard'] },
        attrs['title'],
      ],
    },
    ordered_list: {
      attrs: { order: { default: 1, validate: 'number' }, tight: { default: true, validate: 'boolean' } },
      content: 'list_item+',
      group: 'block',
      parseDOM: [{ tag: 'ol', getAttrs: (dom) => ({ order: Number(dom.getAttribute('start') ?? 1) }) }],
      toDOM: (node) => ['ol', { start: node.attrs['order'] }, 0],
    },
    bullet_list: {
      attrs: { tight: { default: true, validate: 'boolean' } },
      content: 'list_item+',
      group: 'block',
      parseDOM: [{ tag: 'ul' }],
      toDOM: () => ['ul', 0],
    },
    task_list: {
      attrs: { tight: { default: true, validate: 'boolean' } },
      content: 'task_item+',
      group: 'block',
      parseDOM: [{ tag: 'ul[data-tasks]', priority: 60 }],
      toDOM: () => ['ul', { 'data-tasks': '' }, 0],
    },
    list_item: { ...listItem, parseDOM: [{ tag: 'li' }], toDOM: () => ['li', 0] },
    task_item: {
      ...listItem,
      attrs: { checked: { default: false, validate: 'boolean' } },
      parseDOM: [
        {
          tag: 'li[data-checked]',
          priority: 60,
          getAttrs: (dom) => ({ checked: dom.getAttribute('data-checked') === 'true' }),
        },
      ],
      toDOM: (node) => ['li', { 'data-checked': String(node.attrs['checked']) }, 0],
    },
    table: table ?? {},
    table_row: table_row ?? {},
    table_cell: table_cell ?? {},
    table_header: table_header ?? {},
    image: {
      attrs: {
        src: { validate: 'string' },
        alt: { default: '', validate: 'string' },
        title: { default: null, validate: 'string|null' },
      },
      inline: true,
      group: 'inline',
      draggable: true,
      parseDOM: [
        {
          tag: 'img[src]',
          getAttrs: (dom) => ({
            src: dom.getAttribute('src'),
            alt: dom.getAttribute('alt') ?? '',
            title: dom.getAttribute('title'),
          }),
        },
      ],
      toDOM: ({ attrs }) => ['img', { src: attrs['src'], alt: attrs['alt'], title: attrs['title'] }],
    },
    hard_break: {
      inline: true,
      group: 'inline',
      selectable: false,
      parseDOM: [{ tag: 'br' }],
      toDOM: () => ['br'],
    },
    text: { group: 'inline' },
  },
  marks: {
    link: {
      attrs: { href: { validate: 'string' }, title: { default: null, validate: 'string|null' } },
      inclusive: false,
      parseDOM: [
        {
          tag: 'a[href]',
          getAttrs: (dom) => ({ href: dom.getAttribute('href'), title: dom.getAttribute('title') }),
        },
      ],
      toDOM: ({ attrs }) => ['a', { href: attrs['href'], title: attrs['title'] }, 0],
    },
    em: { parseDOM: [{ tag: 'em' }, { tag: 'i' }], toDOM: () => ['em', 0] },
    strong: { parseDOM: [{ tag: 'strong' }, { tag: 'b' }], toDOM: () => ['strong', 0] },
    strike: { parseDOM: [{ tag: 's' }, { tag: 'del' }], toDOM: () => ['s', 0] },
    code: { code: true, parseDOM: [{ tag: 'code' }], toDOM: () => ['code', 0] },
  },
})
