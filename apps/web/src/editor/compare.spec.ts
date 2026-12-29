import { parseMarkdown } from '@artefacts/page-format/markdown'
import { describe, expect, it } from 'vitest'

import { additions, compare } from './compare'

function changes(before: string, after: string) {
  const { page, marks } = compare(parseMarkdown(before), parseMarkdown(after))

  return marks.map(({ from, to, kind }) => `${kind}: ${page.textBetween(from, to, ' ')}`)
}

describe('comparing two versions of a page', () => {
  it('marks nothing when nothing changed', () => {
    expect(changes('One.\n\n- a\n- b', 'One.\n\n- a\n- b')).toEqual([])
  })

  it('marks the changed words inside a paragraph', () => {
    expect(changes('Tell me first. Tag it later.', 'Tell me first. Tag it now.')).toEqual([
      'removed: later.',
      'added: now.',
    ])
  })

  it('marks one stretch when the changed words are close together', () => {
    const { page, marks } = compare(
      parseMarkdown('Ready. Tag it once I agree.'),
      parseMarkdown('Ready. Tag it yourself when the tests pass.'),
    )
    const removed = marks
      .filter(({ kind }) => kind === 'removed')
      .map(({ from, to }) => page.textBetween(from, to))
    expect(removed.join('')).toBe('once I agree.')
  })

  it('marks a new list item and leaves the others alone', () => {
    expect(changes('- [x] Merged\n- [x] Written', '- [x] Merged\n- [x] Written\n- [ ] Tried')).toEqual([
      'added: Tried',
    ])
  })

  it('marks a removed block and the block that replaced it with another kind', () => {
    expect(changes('Old text', '## New heading')).toEqual(['removed: Old text', 'added: New heading'])
  })

  it('says where the first changed block ends', () => {
    const { page, firstChangeEnd } = compare(parseMarkdown('One.\n\nTwo.'), parseMarkdown('One.\n\nThree.'))
    expect(firstChangeEnd).toBe(page.content.size)
  })
})

describe('the additions between two texts', () => {
  it('are marked in the second text, without what was removed', () => {
    const { page, marks } = additions(
      parseMarkdown('Old title\n\nShip on Monday.'),
      parseMarkdown('## New title\n\nShip on Tuesday.'),
    )

    expect(page.eq(parseMarkdown('## New title\n\nShip on Tuesday.'))).toBe(true)
    expect(marks.map(({ from, to }) => page.textBetween(from, to))).toEqual(['New title', 'Tuesday.'])
  })
})
