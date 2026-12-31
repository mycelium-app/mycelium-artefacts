import MarkdownIt, { type StateCore, type Token } from 'markdown-it'
import {
  defaultMarkdownSerializer,
  MarkdownParser,
  MarkdownSerializer,
  type MarkdownSerializerState,
} from 'prosemirror-markdown'
import type { Mark, Node } from 'prosemirror-model'

import { parseReference, referenceAddress } from './references.js'
import { type EmbedKind, NOTE_KINDS, schema } from './schema.js'

const NOTE_START = new RegExp(`^\\[!(${NOTE_KINDS.join('|')})\\][ \\t]*(?:\\n|$)`, 'i')
const TASK_START = /^\[([ xX])\](?: |$)/

function closingIndex(tokens: Token[], opening: number): number {
  const level = tokens[opening]?.level

  return tokens.findIndex((token, index) => index > opening && token.level === level && token.nesting === -1)
}

function removeStart(inline: Token, length: number): void {
  inline.content = inline.content.slice(length)

  let left = length

  while (left > 0 && inline.children?.[0]) {
    const [first] = inline.children

    if (first.type === 'text' && first.content.length > left) {
      first.content = first.content.slice(left)
      left = 0
    } else {
      left -= first.type === 'softbreak' ? 1 : first.content.length
      inline.children.shift()
    }
  }
}

function markNotes({ tokens }: StateCore): void {
  for (let index = tokens.length - 1; index >= 0; index -= 1) {
    const [quote, paragraph, inline] = tokens.slice(index, index + 3)
    const [start, kind] = NOTE_START.exec(inline?.content ?? '') ?? []

    if (
      quote?.type === 'blockquote_open' &&
      paragraph?.type === 'paragraph_open' &&
      inline &&
      start &&
      kind
    ) {
      const closing = tokens[closingIndex(tokens, index)]
      quote.type = 'note_open'
      quote.meta = { kind: kind.toLowerCase() }

      if (closing) {
        closing.type = 'note_close'
      }

      const isWholeParagraph = start.length >= inline.content.length
      const isWholeNote = tokens[index + 4] === closing

      if (isWholeParagraph && !isWholeNote) {
        tokens.splice(index + 1, 3)
      } else {
        removeStart(inline, start.length)
      }
    }
  }
}

function markTasks({ tokens }: StateCore): void {
  tokens.forEach((list, start) => {
    if (list.type !== 'bullet_list_open') {
      return
    }

    const end = closingIndex(tokens, start)
    const items = tokens
      .map((token, index) => ({ token, index }))
      .filter(({ token, index }) => index > start && index < end && token.level === list.level + 1)
    const texts = items
      .filter(({ token }) => token.type === 'list_item_open')
      .map(({ index }) => (tokens[index + 1]?.type === 'paragraph_open' ? tokens[index + 2] : undefined))
    const starts = texts.map((inline) => TASK_START.exec(inline?.content ?? ''))

    if (starts.some((found) => !found)) {
      return
    }

    list.type = 'task_list_open'
    const closing = tokens[end]

    if (closing) {
      closing.type = 'task_list_close'
    }

    let position = -1

    for (const { token } of items) {
      if (token.type === 'list_item_open') {
        position += 1
        token.type = 'task_item_open'
        token.meta = { checked: starts[position]?.[1]?.toLowerCase() === 'x' }
      } else if (token.type === 'list_item_close') {
        token.type = 'task_item_close'
      }
    }

    texts.forEach((inline, index) => inline && removeStart(inline, starts[index]?.[0].length ?? 0))
  })
}

function markEmbeds({ tokens }: StateCore): void {
  for (let index = tokens.length - 1; index >= 0; index -= 1) {
    const [paragraph, inline] = tokens.slice(index, index + 2)
    const [image, ...others] = inline?.children ?? []
    const isAlone = paragraph?.type === 'paragraph_open' && image?.type === 'image' && others.length === 0
    const reference = isAlone ? parseReference(String(image.attrGet('src') ?? '')) : undefined
    const isListItemStart = /^(list|task)_item_open$/.test(tokens[index - 1]?.type ?? '')

    if (paragraph && image && reference && !isListItemStart) {
      paragraph.type = 'embed'
      paragraph.nesting = 0
      paragraph.meta = { ...reference, title: image.content }
      tokens.splice(index + 1, 2)
    }
  }
}

function leaveColonsOutOfAddresses({ tokens, Token }: StateCore): void {
  for (const { children } of tokens) {
    children?.forEach((link, index) => {
      const address = children[index + 1]
      const isBare = link.type === 'link_open' && link.markup === 'linkify'
      const colons = /:+$/.exec(address?.content ?? '')?.[0]

      if (!isBare || !colons || !address) {
        return
      }

      const withoutColons = (text: string) => text.slice(0, -colons.length)
      address.content = withoutColons(address.content)
      link.attrSet('href', withoutColons(String(link.attrGet('href') ?? '')))

      const after = new Token('text', '', 0)
      after.content = colons
      children.splice(index + 3, 0, after)
    })
  }
}

const tokenizer = new MarkdownIt({ html: false, linkify: true })
tokenizer.linkify.set({ fuzzyLink: false, fuzzyEmail: false })
tokenizer.core.ruler.push('colons', leaveColonsOutOfAddresses)
tokenizer.core.ruler.push('notes', markNotes)
tokenizer.core.ruler.push('tasks', markTasks)
tokenizer.core.ruler.push('embeds', markEmbeds)

function isTight(tokens: Token[], start: number): boolean {
  const paragraph = tokens.slice(start).find((token) => token.type === 'paragraph_open')

  return paragraph?.hidden ?? true
}

function alignOf(token: Token): { align: string | null } {
  return { align: /text-align:\s*(\w+)/.exec(String(token.attrGet('style') ?? ''))?.[1] ?? null }
}

const parser = new MarkdownParser(schema, tokenizer, {
  blockquote: { block: 'blockquote' },
  note: { block: 'note', getAttrs: (token) => token.meta },
  paragraph: { block: 'paragraph' },
  list_item: { block: 'list_item' },
  task_item: { block: 'task_item', getAttrs: (token) => token.meta },
  bullet_list: { block: 'bullet_list', getAttrs: (_, tokens, index) => ({ tight: isTight(tokens, index) }) },
  task_list: { block: 'task_list', getAttrs: (_, tokens, index) => ({ tight: isTight(tokens, index) }) },
  ordered_list: {
    block: 'ordered_list',
    getAttrs: (token, tokens, index) => ({
      order: Number(token.attrGet('start') ?? 1),
      tight: isTight(tokens, index),
    }),
  },
  heading: { block: 'heading', getAttrs: (token) => ({ level: Number(token.tag.slice(1)) }) },
  code_block: { block: 'code_block', noCloseToken: true },
  fence: {
    block: 'code_block',
    getAttrs: (token) => ({ language: token.info.trim() }),
    noCloseToken: true,
  },
  hr: { node: 'horizontal_rule' },
  embed: { node: 'embed', getAttrs: (token) => token.meta },
  image: {
    node: 'image',
    getAttrs: (token) => ({
      src: token.attrGet('src') ?? '',
      alt: token.content,
      title: token.attrGet('title'),
    }),
  },
  hardbreak: { node: 'hard_break' },
  table: { block: 'table' },
  thead: { ignore: true },
  tbody: { ignore: true },
  tr: { block: 'table_row' },
  th: { block: 'table_header', getAttrs: alignOf },
  td: { block: 'table_cell', getAttrs: alignOf },
  em: { mark: 'em' },
  strong: { mark: 'strong' },
  s: { mark: 'strike' },
  link: {
    mark: 'link',
    getAttrs: (token) => ({ href: token.attrGet('href') ?? '', title: token.attrGet('title') }),
  },
  code_inline: { mark: 'code', noCloseToken: true },
})

const { nodes, marks } = defaultMarkdownSerializer

function isBareAddress(mark: Mark, parent: Node, index: number): boolean {
  const { href, title } = mark.attrs
  const [node, next] = [parent.child(index), parent.maybeChild(index + 1)]
  const isLast = index + 2 >= parent.childCount
  const endsAddress = isLast ? /^(?:[\s)]|[,.:;!?]+(?:\s|$))/ : /^(?:[\s)]|[,.:;!?]+\s)/

  return (
    !title &&
    /^https?:\/\/[\w./~?=&%#:+@-]*[\w/]$/.test(href) &&
    node.text === href &&
    node.marks.length === 1 &&
    (!next || (next.isText && endsAddress.test(next.text ?? '') && next.marks.length === 0))
  )
}

function plainText(state: MarkdownSerializerState, text: string): string {
  const { inlineContext } = state as unknown as { inlineContext: { text: string; start: boolean } | null }
  const escaped = state.esc(text, inlineContext?.start === true && inlineContext.text === '')
  const couldBeLink = /\]\s*[([:]|^\[[ xX]\]|^\[!/.test(text)

  return couldBeLink ? escaped : escaped.replace(/\\([[\]])/g, '$1')
}

function writeTable(state: MarkdownSerializerState, table: Node): void {
  const cellText = (cell: Node) => {
    const paragraph = schema.node('paragraph', null, cell.content)

    return serializer
      .serialize(schema.node('doc', null, [paragraph]))
      .replace(/\\?\n/g, ' ')
      .replaceAll('|', '\\|')
  }
  const line = (cells: string[]) => `| ${cells.join(' | ')} |`

  table.forEach((row, _, index) => {
    const cells = row.children

    if (index > 0) {
      state.ensureNewLine()
    }

    state.write(line(cells.map(cellText)))

    if (index === 0) {
      const rules = cells.map(({ attrs: { align } }) =>
        align === 'center' ? ':---:' : align === 'right' ? '---:' : align === 'left' ? ':---' : '---',
      )
      state.ensureNewLine()
      state.write(line(rules))
    }
  })
  state.closeBlock(table)
}

const serializer: MarkdownSerializer = new MarkdownSerializer(
  {
    ...nodes,
    note(state, node) {
      state.wrapBlock('> ', null, node, () => {
        state.write(`[!${String(node.attrs['kind']).toUpperCase()}]`)
        state.ensureNewLine()
        state.renderContent(node)
      })
    },
    code_block(state, node) {
      const longest = Math.max(2, ...(node.textContent.match(/`{3,}/g) ?? []).map((ticks) => ticks.length))
      const fence = '`'.repeat(longest + 1)

      state.write(`${fence}${node.attrs['language']}\n`)
      state.text(node.textContent, false)
      state.ensureNewLine()
      state.write(fence)
      state.closeBlock(node)
    },
    bullet_list: (state, node) => state.renderList(node, '  ', () => '- '),
    task_list: (state, node) =>
      state.renderList(node, '  ', (index) => `- [${node.child(index).attrs['checked'] ? 'x' : ' '}] `),
    task_item: (state, node) => state.renderContent(node),
    embed(state, node) {
      const { kind, target, artboard, title } = node.attrs
      const address = referenceAddress({ kind: kind as EmbedKind, target, artboard })

      state.write(`![${state.esc(title)}](${address})`)
      state.closeBlock(node)
    },
    table: writeTable,
    text(state, node, parent, index) {
      const text = node.text ?? ''
      const isAddress = node.marks.some(
        (mark) => mark.type.name === 'link' && isBareAddress(mark, parent, index),
      )

      state.text(isAddress ? text : plainText(state, text), false)
    },
  },
  {
    ...marks,
    strike: { open: '~~', close: '~~', mixable: true, expelEnclosingWhitespace: true },
    link: {
      open(_, mark, parent, index) {
        return isBareAddress(mark, parent, index) ? '' : '['
      },
      close(_, mark, parent, index) {
        const { href, title } = mark.attrs

        if (isBareAddress(mark, parent, index - 1)) {
          return ''
        }

        return `](${href.replace(/[()"]/g, '\\$&')}${title ? ` "${title.replaceAll('"', '\\"')}"` : ''})`
      },
      mixable: true,
    },
  },
)

export function parseMarkdown(markdown: string): Node {
  const parsed = parser.parse(markdown)

  return parsed.childCount > 0 ? parsed : schema.node('doc', null, [schema.node('paragraph')])
}

export function toMarkdown(page: Node): string {
  return serializer.serialize(page)
}
