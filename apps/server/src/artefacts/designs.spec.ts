import { describe, expect, it } from 'vitest'

import { type Design, type Item, merge } from './design-merge.js'
import { removeItem, setArtboard } from './designs.js'

const note = (id: string, fields: object = {}): Item => ({ id, type: 'note', x: 0, text: id, ...fields })
const design = (...items: Item[]): Design => ({ pages: [{ id: 'p1', name: 'Page 1', items }] })
const ids = (from: Design) => from.pages.map((page) => page.items.map((item) => item.id))

describe('merging two edits of one design', () => {
  it('keeps changes to different items', () => {
    const base = design(note('n1'), note('n2'))

    const merged = merge(
      base,
      design(note('n1', { x: 40 }), note('n2')),
      design(note('n1'), note('n2', { text: 'Retry' })),
    )

    expect(merged).toEqual(design(note('n1', { x: 40 }), note('n2', { text: 'Retry' })))
  })

  it('keeps changes to different fields of the same item', () => {
    const merged = merge(
      design(note('n1')),
      design(note('n1', { x: 40 })),
      design(note('n1', { text: 'Retry' })),
    )

    expect(merged).toEqual(design(note('n1', { x: 40, text: 'Retry' })))
  })

  it('keeps both items when both edits added one with the same id', () => {
    const merged = merge(
      design(),
      design(note('n1', { text: 'ours' })),
      design(note('n1', { text: 'theirs' })),
    )

    expect(merged).toEqual(design(note('n1', { text: 'theirs' }), note('n2', { text: 'ours' })))
  })

  it('keeps removals from both edits', () => {
    const base = design(note('n1'), note('n2'), note('n3'))

    expect(ids(merge(base, design(note('n2'), note('n3')), design(note('n1'), note('n2'))))).toEqual([['n2']])
  })

  it('keeps a new stacking order around an item added meanwhile', () => {
    const base = design(note('n1'), note('n2'))

    const merged = merge(base, design(note('n2'), note('n1')), design(note('n1'), note('n3'), note('n2')))

    expect(ids(merged)).toEqual([['n2', 'n1', 'n3']])
  })

  it('keeps a page added, a page renamed and a page removed', () => {
    const base: Design = {
      pages: [...design(note('n1')).pages, { id: 'p2', name: 'Old', items: [note('n2')] }],
    }
    const ours: Design = {
      pages: [
        { id: 'p1', name: 'Screens', items: [note('n1')] },
        { id: 'p3', name: 'New', items: [note('n5')] },
      ],
    }

    const merged = merge(base, ours, base)

    expect(merged).toEqual(ours)
  })
})

describe('changing an artboard', () => {
  it('places a new one beside the others', () => {
    const first = setArtboard(design(), { html: '<p>One', w: 360 })
    const second = setArtboard(first.design, { html: '<p>Two', name: 'Phone' })

    expect(second.id).toBe('a2')
    expect(second.design.pages[0]?.items[1]).toMatchObject({ name: 'Phone', x: 440, y: 0, html: '<p>Two' })
  })

  it('replaces only the HTML of the one named', () => {
    const { design: before, id } = setArtboard(design(note('n1')), { html: '<p>One', name: 'Phone', w: 360 })

    const after = setArtboard(before, { artboard: id, html: '<p>Two' })

    expect(after.design.pages[0]?.items).toMatchObject([
      { id: 'n1' },
      { id, name: 'Phone', w: 360, html: '<p>Two' },
    ])
  })

  it('names what is missing', () => {
    expect(() => setArtboard(design(), { artboard: 'a9', html: 'x' })).toThrow('no artboard a9')
    expect(() => removeItem(design(), 'n9')).toThrow('no item n9')
  })
})
