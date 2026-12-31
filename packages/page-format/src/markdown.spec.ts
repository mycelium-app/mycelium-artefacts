import { describe, expect, it } from 'vitest'

import { parseMarkdown, toMarkdown } from './markdown.js'

const ID = '6f1f2c5e-0c0b-4d0e-9a41-2f1f6f0f7a10'
const roundTrip = (markdown: string) => toMarkdown(parseMarkdown(markdown))

describe('Markdown that comes back as it was written', () => {
  it.each([
    ['headings', '# One\n\n###### Six'],
    ['marks', 'A *little* **bold** ~~gone~~ `code_here` text'],
    ['nested marks', '**bold *and italic* text**'],
    ['nested lists', '- One\n  - Inside\n- Two\n\n1. First\n2. Second'],
    ['a list that starts at 4', '4. Four\n5. Five'],
    ['a loose list', '- One\n\n- Two'],
    ['a to-do list', '- [x] Merged\n- [ ] Tried\n  - [ ] On a phone'],
    ['a to-do list with an empty item', '- [ ] One\n- [ ] '],
    ['every kind of note', '> [!NOTE]\n> One\n\n> [!WARNING]\n> Two\n>\n> - Three'],
    ['a quote', '> Said\n>\n> twice'],
    ['a table', '| Name | Count |\n| :--- | ---: |\n| a \\| b | **2** |\n|  | 3 |'],
    ['code', '```ts\nconst a = `x`\n\n  b\n```'],
    ['code that has a fence', '````md\n```\ncode\n```\n````'],
    ['a rule', 'One\n\n---\n\nTwo'],
    ['a line break', 'One\\\nTwo'],
    ['links', 'See [Architecture](page:' + ID + ') and [the site](https://example.com/a_b "Title")'],
    ['a bare address', 'See https://example.com/a_b_c?x=1&y=2, then stop'],
    ['a bare address before a colon', 'See https://example.com/a: next, and https://example.com/b:'],
    [
      'a bare address before other punctuation',
      'https://example.com/a; https://example.com/b. (https://example.com/c)',
    ],
    ['a bare address with a port', 'See https://example.com:8080/a:b, then stop'],
    ['an image', 'Before ![Chart](https://example.com/a.png) after'],
    [
      'an embed',
      `One\n\n![Webhook retry](artefact:${ID})\n\n![Phone](artefact:${ID}#a1)\n\n![Releasing](page:${ID})`,
    ],
    ['text that looks like syntax', '\\*not bold\\* and snake_case_name, 3 \\* 4 [maybe] a[0]'],
    ['footnotes, which stay text', 'Said[^1]\n\n[^1] The source'],
    ['HTML, which stays text', '<div>Hello</div>'],
  ])('%s', (_, markdown) => {
    expect(roundTrip(markdown)).toBe(markdown)
  })

  it('leaves a colon after a bare address out of the link', () => {
    const [address, colon] = parseMarkdown('https://example.com/a: next').child(0).children

    expect(address?.marks[0]?.attrs['href']).toBe('https://example.com/a')
    expect(colon?.text).toBe(': next')
    expect(colon?.marks).toEqual([])
  })

  it('settles after one pass', () => {
    const messy =
      '* One\n* Two\n\nTitle\n=====\n\n[ref]: https://example.com\n\nSee [ref] and [ ] and [x](y) \\[a](b)\n\n+ [ ] a\n+ b'
    const once = roundTrip(messy)

    expect(roundTrip(once)).toBe(once)
  })
})

it('reads the American spelling Mycelium writes', () => {
  expect(roundTrip(`![A](artifact:${ID})`)).toBe(`![A](artefact:${ID})`)
})

it('gives an empty page one paragraph', () => {
  expect(parseMarkdown('').childCount).toBe(1)
  expect(roundTrip('')).toBe('')
})

it('keeps a note that has only its kind', () => {
  expect(parseMarkdown('> [!TIP]').firstChild?.type.name).toBe('note')
})

it('does not make links that run scripts', () => {
  const page = parseMarkdown('[a](javascript:alert(1))')

  expect(page.textContent).toBe('[a](javascript:alert(1))')
})
