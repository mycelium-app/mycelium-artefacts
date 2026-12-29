import { afterAll, beforeAll, expect, it } from 'vitest'

import { createTestApp, type TestApp, type TestPerson } from '../testing/test-app.js'
import type { SearchHit } from './search.schemas.js'
import { SearchService } from './search.service.js'

let test: TestApp
let sam: TestPerson
let harbour: string
let ledger: string

beforeAll(async () => {
  test = await createTestApp()
  sam = await test.person('sam')
  const collection = async (name: string) =>
    (await sam.post('/api/collections', { name }).expect(201)).body.id
  harbour = await collection('harbour')
  ledger = await collection('ledger')
  await sam
    .post('/api/pages', {
      collectionId: harbour,
      title: 'Architecture',
      body: '# Queue\n\n- A failed **webhook** waits, then the queue will [retry](https://example.com) it.',
    })
    .expect(201)
  await sam.post('/api/pages', { collectionId: ledger, title: 'Retry rules', body: 'None.' }).expect(201)
  await sam
    .post('/api/artefacts', {
      kind: 'design',
      title: 'Webhook screens',
      content: JSON.stringify({
        pages: [{ id: 'p1', items: [{ id: 'a1', type: 'artboard', name: 'Retry now', html: '<p>hidden' }] }],
      }),
    })
    .expect(201)
  await sam
    .post('/api/artefacts', { kind: 'page', title: 'Votes', content: '<style>retry{}</style><p>Lunch' })
    .expect(201)
})
afterAll(() => test.close())

const search = async (query: string): Promise<SearchHit[]> =>
  (await sam.get(`/api/search?${query}`).expect(200)).body
const titles = (hits: SearchHit[]) => hits.map((hit) => hit.title).sort()

it('finds pages and artefacts by their title and their text, by word stem and start of a word', async () => {
  expect(titles(await search('q=retr'))).toEqual(['Architecture', 'Retry rules', 'Webhook screens'])
  expect(titles(await search('q=retries'))).toEqual(['Architecture', 'Retry rules', 'Webhook screens'])
  expect(titles(await search('q=webhook+retry'))).toEqual(['Architecture', 'Webhook screens'])
})

it('narrows by kind and by collection', async () => {
  expect(titles(await search('q=retry&kind=artefacts'))).toEqual(['Webhook screens'])
  expect(titles(await search(`q=retry&collectionId=${ledger}`))).toEqual(['Retry rules'])
})

it('shows the words around a match without Markdown', async () => {
  const [hit] = await search(`q=retry&collectionId=${harbour}`)

  expect(hit?.snippet).toEqual([
    { text: 'Queue A failed webhook waits, then the queue will ', isHit: false },
    { text: 'retry', isHit: true },
    { text: ' it.', isHit: false },
  ])
  expect(hit).toMatchObject({ kind: 'page', collectionName: 'harbour' })
})

it('leaves the address of a long link out of the words around a match', async () => {
  const target = '5b0f3a52-8c1c-4f6e-9a57-0e6c1d1f2a3b'
  await sam
    .post('/api/pages', {
      collectionId: ledger,
      title: 'Screens',
      body: `![Lighthouse screens](artefact:${target}) shows them. ${'More text follows here. '.repeat(20)}`,
    })
    .expect(201)
  const [hit] = await search('q=lighthouse')

  expect(hit?.snippet.map(({ text }) => text).join('')).toMatch(/^Lighthouse screens shows them\./)
})

it('copes with punctuation and nothing at all', async () => {
  expect(await search('q=')).toEqual([])
  expect(await search(`q=${encodeURIComponent("' & | ! :* (")}`)).toEqual([])
})

it('gives an agent only what its group may open, with any of its words', async () => {
  const groupId = (await sam.post('/api/groups', { name: 'Work' }).expect(201)).body.id
  const agent = {
    kind: 'agent',
    ownerId: sam.ownerId,
    name: 'Archivist',
    connectionId: crypto.randomUUID(),
    reader: { kind: 'group', id: groupId },
    chatId: null,
  } as const
  await sam.put(`/api/access/collection/${ledger}/group/${groupId}`, { level: 'view' }).expect(200)

  const found = await test.app.get(SearchService).search(agent, { q: 'unrelated retry words' })

  expect(titles(found)).toEqual(['Retry rules'])
})

it('hides everything from other people', async () => {
  const alex = await test.person('alex')

  await alex.get('/api/search?q=retry').expect(200, [])
})
