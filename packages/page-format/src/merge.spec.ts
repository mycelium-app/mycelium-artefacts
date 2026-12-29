import { describe, expect, it } from 'vitest'

import { parseMarkdown, toMarkdown } from './markdown.js'
import { mergePages } from './merge.js'

function merge(base: string, ours: string, theirs: string) {
  const { merged, proposed, hasConflict } = mergePages(
    parseMarkdown(base),
    parseMarkdown(ours),
    parseMarkdown(theirs),
  )

  return { merged: toMarkdown(merged), proposed: toMarkdown(proposed), hasConflict }
}

const clean = (merged: string) => ({ merged, proposed: merged, hasConflict: false })

describe('merging an agent’s edit into a page that changed meanwhile', () => {
  it.each([
    ['different paragraphs', 'A\n\nB\n\nC', 'A1\n\nB\n\nC', 'A\n\nB\n\nC1', 'A1\n\nB\n\nC1'],
    ['paragraphs next to each other', 'A\n\nB', 'A1\n\nB', 'A\n\nB1', 'A1\n\nB1'],
    ['a paragraph added after one that changed', 'A\n\nB', 'A\n\nB\n\nNew', 'A\n\nB1', 'A\n\nB1\n\nNew'],
    [
      'a paragraph added on both sides',
      'A\n\nB',
      'A\n\nOurs\n\nB',
      'A\n\nTheirs\n\nB',
      'A\n\nTheirs\n\nOurs\n\nB',
    ],
    ['a paragraph removed', 'A\n\nB\n\nC', 'A\n\nC', 'A\n\nB\n\nC1', 'A\n\nC1'],
    ['the same edit twice', 'A\n\nB', 'A1\n\nB', 'A1\n\nB', 'A1\n\nB'],
    [
      'different items of one list',
      '- [ ] A\n- [ ] B',
      '- [x] A\n- [ ] B',
      '- [ ] A\n- [x] B',
      '- [x] A\n- [x] B',
    ],
    ['a page that was empty', '', 'Ours', '', 'Ours'],
  ])('keeps %s', (_, base, ours, theirs, expected) => {
    expect(merge(base, ours, theirs)).toEqual(clean(expected))
  })

  it('leaves a paragraph both changed as the person has it, and proposes the agent’s', () => {
    expect(merge('A\n\nB', 'A1\n\nB1', 'A\n\nB2')).toEqual({
      merged: 'A1\n\nB2',
      proposed: 'A1\n\nB1',
      hasConflict: true,
    })
  })

  it('does not drop a paragraph the person changed and the agent removed', () => {
    expect(merge('A\n\nB', 'A', 'A\n\nB1')).toEqual({ merged: 'A\n\nB1', proposed: 'A', hasConflict: true })
  })
})
