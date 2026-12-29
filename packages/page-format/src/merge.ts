import { Fragment, type Node } from 'prosemirror-model'

import { toMarkdown } from './markdown.js'
import { schema } from './schema.js'

type Hunk = { start: number; end: number; blocks: readonly Node[] }
type MergedBlocks = { merged: Node[]; proposed: Node[]; hasConflict: boolean }

export type Merge = { merged: Node; proposed: Node; hasConflict: boolean }

const LISTS = ['bullet_list', 'ordered_list', 'task_list']

function keyOf(block: Node): string {
  const list = { list_item: 'bullet_list', task_item: 'task_list' }[block.type.name]

  return toMarkdown(schema.node('doc', null, [list ? schema.node(list, null, [block]) : block]))
}

export function diff(
  before: string[],
  after: string[],
): { start: number; end: number; from: number; to: number }[] {
  const lengths = Array.from({ length: before.length + 1 }, () => new Uint32Array(after.length + 1))
  const lengthAt = (left: number, right: number) => lengths[left]?.[right] ?? 0

  for (let left = before.length - 1; left >= 0; left -= 1) {
    const row = lengths[left] ?? []

    for (let right = after.length - 1; right >= 0; right -= 1) {
      row[right] =
        before[left] === after[right]
          ? lengthAt(left + 1, right + 1) + 1
          : Math.max(lengthAt(left + 1, right), lengthAt(left, right + 1))
    }
  }

  const changes = []
  let [left, right] = [0, 0]

  while (left < before.length || right < after.length) {
    if (left < before.length && right < after.length && before[left] === after[right]) {
      left += 1
      right += 1
      continue
    }

    const [start, from] = [left, right]

    while (
      (left < before.length || right < after.length) &&
      !(left < before.length && right < after.length && before[left] === after[right])
    ) {
      if (
        right >= after.length ||
        (left < before.length && lengthAt(left + 1, right) >= lengthAt(left, right + 1))
      ) {
        left += 1
      } else {
        right += 1
      }
    }

    changes.push({ start, end: left, from, to: right })
  }

  return changes
}

function hunksOf(base: readonly Node[], changed: readonly Node[]): Hunk[] {
  return diff(base.map(keyOf), changed.map(keyOf)).map(({ start, end, from, to }) => ({
    start,
    end,
    blocks: changed.slice(from, to),
  }))
}

const overlaps = (left: Hunk, right: Hunk) => left.start < right.end && right.start < left.end
const isInside = (inner: Hunk, outer: Hunk) => inner.start > outer.start && inner.start < outer.end

function applied(base: readonly Node[], hunks: Hunk[], start: number, end: number): Node[] {
  const blocks: Node[] = []
  let at = start

  for (const hunk of hunks) {
    blocks.push(...base.slice(at, hunk.start), ...hunk.blocks)
    at = hunk.end
  }

  return [...blocks, ...base.slice(at, end)]
}

function sameBlocks(left: readonly Node[], right: readonly Node[]): boolean {
  return (
    left.length === right.length &&
    left.every((block, index) => keyOf(block) === keyOf(right[index] ?? block))
  )
}

function settle(base: readonly Node[], ours: readonly Node[], theirs: readonly Node[]): MergedBlocks {
  if (sameBlocks(ours, theirs) || sameBlocks(base, ours)) {
    return { merged: [...theirs], proposed: [...theirs], hasConflict: false }
  }

  if (sameBlocks(base, theirs)) {
    return { merged: [...ours], proposed: [...ours], hasConflict: false }
  }

  const [before, mine, other] = [base[0], ours[0], theirs[0]]
  const isOne = base.length === 1 && ours.length === 1 && theirs.length === 1

  if (
    isOne &&
    before &&
    mine &&
    other &&
    LISTS.includes(before.type.name) &&
    before.type === mine.type &&
    before.type === other.type
  ) {
    const items = mergeBlocks(before.children, mine.children, other.children)

    if (items.merged.length > 0 && items.proposed.length > 0) {
      return {
        merged: [other.copy(Fragment.from(items.merged))],
        proposed: [other.copy(Fragment.from(items.proposed))],
        hasConflict: items.hasConflict,
      }
    }
  }

  if (base.length > 1 && base.length === ours.length && base.length === theirs.length) {
    const parts = base.map((block, index) =>
      settle([block], ours.slice(index, index + 1), theirs.slice(index, index + 1)),
    )

    return {
      merged: parts.flatMap((part) => part.merged),
      proposed: parts.flatMap((part) => part.proposed),
      hasConflict: parts.some((part) => part.hasConflict),
    }
  }

  return { merged: [...theirs], proposed: [...ours], hasConflict: true }
}

function mergeBlocks(base: readonly Node[], ours: readonly Node[], theirs: readonly Node[]): MergedBlocks {
  const waiting = [
    ...hunksOf(base, theirs).map((hunk) => ({ hunk, isOurs: false })),
    ...hunksOf(base, ours).map((hunk) => ({ hunk, isOurs: true })),
  ].sort((left, right) => left.hunk.start - right.hunk.start || left.hunk.end - right.hunk.end)
  const result: MergedBlocks = { merged: [], proposed: [], hasConflict: false }
  let at = 0

  while (waiting.length > 0) {
    const group = waiting.splice(0, 1)
    let next = waiting[0]

    while (
      next &&
      group.some(
        ({ hunk }) =>
          next && (overlaps(hunk, next.hunk) || isInside(next.hunk, hunk) || isInside(hunk, next.hunk)),
      )
    ) {
      group.push(...waiting.splice(0, 1))
      next = waiting[0]
    }

    const start = Math.min(...group.map(({ hunk }) => hunk.start))
    const end = Math.max(...group.map(({ hunk }) => hunk.end))
    const side = (isOurs: boolean) =>
      applied(
        base,
        group.filter((each) => each.isOurs === isOurs).map((each) => each.hunk),
        start,
        end,
      )
    const settled = settle(base.slice(start, end), side(true), side(false))
    const between = base.slice(at, start)

    result.merged.push(...between, ...settled.merged)
    result.proposed.push(...between, ...settled.proposed)
    result.hasConflict ||= settled.hasConflict
    at = end
  }

  result.merged.push(...base.slice(at))
  result.proposed.push(...base.slice(at))

  return result
}

export function mergePages(base: Node, ours: Node, theirs: Node): Merge {
  const { merged, proposed, hasConflict } = mergeBlocks(base.children, ours.children, theirs.children)
  const pageOf = (blocks: readonly Node[]) =>
    schema.node('doc', null, blocks.length > 0 ? blocks : [schema.node('paragraph')])

  return { merged: pageOf(merged), proposed: pageOf(proposed), hasConflict }
}
