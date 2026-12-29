import { toMarkdown } from '@artefacts/page-format/markdown'
import { diff } from '@artefacts/page-format/merge'
import { schema } from '@artefacts/page-format/schema'
import { Fragment, type Node } from 'prosemirror-model'
import { EditorState } from 'prosemirror-state'

export type Mark = { from: number; to: number; kind: 'added' | 'removed'; isBlock: boolean }
export type Comparison = { page: Node; marks: Mark[]; firstChangeEnd: number | undefined }

type Part = { nodes: Node[]; marks: Mark[] }
type Hunk = ReturnType<typeof diff>[number]

const CLOSE_WORDS = 8

function sizeOf(nodes: Node[]): number {
  return nodes.reduce((size, node) => size + node.nodeSize, 0)
}

function append(whole: Part, part: Part): void {
  const offset = sizeOf(whole.nodes)
  whole.nodes.push(...part.nodes)
  whole.marks.push(...part.marks.map((mark) => ({ ...mark, from: mark.from + offset, to: mark.to + offset })))
}

function marked(nodes: Node[], kind: Mark['kind'], isBlock: boolean): Part {
  if (!isBlock) {
    return { nodes, marks: nodes.length > 0 ? [{ from: 0, to: sizeOf(nodes), kind, isBlock }] : [] }
  }

  let from = 0
  const marks = nodes.map((node) => {
    const mark = { from, to: from + node.nodeSize, kind, isBlock }
    from = mark.to

    return mark
  })

  return { nodes, marks }
}

function wordsOf(block: Node): Node[] {
  return block.children.flatMap((child) =>
    child.isText
      ? (child.text ?? '').split(/(?<=\s)(?=\S)|(?<=\S)(?=\s)/).map((word) => schema.text(word, child.marks))
      : [child],
  )
}

function wordKey(word: Node): string {
  return JSON.stringify(word.toJSON())
}

function joinedNear(hunks: Hunk[]): Hunk[] {
  return hunks.reduce<Hunk[]>((joined, hunk) => {
    const last = joined.at(-1)

    if (last && hunk.start - last.end < CLOSE_WORDS) {
      joined[joined.length - 1] = { start: last.start, end: hunk.end, from: last.from, to: hunk.to }
    } else {
      joined.push(hunk)
    }

    return joined
  }, [])
}

function walk(
  before: readonly Node[],
  after: readonly Node[],
  hunks: Hunk[],
  change: (removed: Node[], added: Node[]) => Part,
): Part {
  const whole: Part = { nodes: [], marks: [] }
  let at = 0

  for (const { start, end, from, to } of hunks) {
    append(whole, { nodes: after.slice(at, from), marks: [] })
    append(whole, change(before.slice(start, end), after.slice(from, to)))
    at = to
  }

  append(whole, { nodes: after.slice(at), marks: [] })

  return whole
}

function compareText(before: Node, after: Node): Part {
  const removed = wordsOf(before)
  const added = wordsOf(after)
  const hunks = joinedNear(diff(removed.map(wordKey), added.map(wordKey)))

  return walk(removed, added, hunks, (gone, fresh) => {
    const part: Part = { nodes: [], marks: [] }
    append(part, marked(gone, 'removed', false))
    append(part, marked(fresh, 'added', false))

    return part
  })
}

function isAlike(before: Node | undefined, after: Node | undefined): boolean {
  return Boolean(before && after && before.type === after.type && !after.isLeaf && !after.type.spec.code)
}

function inside(before: Node, after: Node): Part {
  const { nodes, marks } = after.isTextblock
    ? compareText(before, after)
    : compareBlocks(before.children, after.children)

  return {
    nodes: [after.copy(Fragment.fromArray(nodes))],
    marks: marks.map((mark) => ({ ...mark, from: mark.from + 1, to: mark.to + 1 })),
  }
}

function blockKey(block: Node): string {
  return block.type.isInGroup('block')
    ? toMarkdown(schema.node('doc', null, [block]))
    : JSON.stringify(block.toJSON())
}

function compareBlocks(before: readonly Node[], after: readonly Node[]): Part {
  const hunks = diff(before.map(blockKey), after.map(blockKey))

  return walk(before, after, hunks, (removed, added) => {
    const part: Part = { nodes: [], marks: [] }
    const pairs = Math.max(removed.length, added.length)

    for (let index = 0; index < pairs; index += 1) {
      const [gone, fresh] = [removed[index], added[index]]

      if (gone && fresh && isAlike(gone, fresh)) {
        append(part, inside(gone, fresh))
      } else {
        append(part, marked(gone ? [gone] : [], 'removed', true))
        append(part, marked(fresh ? [fresh] : [], 'added', true))
      }
    }

    return part
  })
}

export function compare(before: Node, after: Node): Comparison {
  const { nodes, marks } = compareBlocks(before.children, after.children)
  const page = schema.node('doc', null, nodes)
  const [first] = marks
  const $first = first && page.resolve(first.from)
  const firstChangeEnd = $first && ($first.depth === 0 ? first.to : $first.after(1))

  return { page, marks, firstChangeEnd }
}

export function additions(before: Node, after: Node): Pick<Comparison, 'page' | 'marks'> {
  const { page, marks } = compare(before, after)
  const { tr } = EditorState.create({ doc: page })

  for (const { from, to } of marks.filter(({ kind }) => kind === 'removed').toReversed()) {
    tr.delete(from, to)
  }

  return {
    page: tr.doc,
    marks: marks
      .filter(({ kind }) => kind === 'added')
      .map((mark) => ({ ...mark, from: tr.mapping.map(mark.from, 1), to: tr.mapping.map(mark.to, -1) })),
  }
}
