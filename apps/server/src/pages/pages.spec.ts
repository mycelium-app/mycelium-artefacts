import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Agent } from '../auth/actor.js'
import { CONFIG, type Config } from '../config/config.js'
import { createDb } from '../db/database.js'
import { openLivePage } from '../testing/live-page.js'
import { createTestApp, type TestApp, type TestPerson } from '../testing/test-app.js'
import { PagesService } from './pages.service.js'

let test: TestApp
let pages: PagesService
let sam: TestPerson
let captain: Agent
let work: string
let harbour: string
let people = 0

beforeAll(async () => {
  test = await createTestApp()
  pages = test.app.get(PagesService)
})
beforeEach(async () => {
  sam = await test.person(`sam-${(people += 1)}`)
  work = (await sam.post('/api/groups', { name: 'Work' }).expect(201)).body.id
  harbour = await collection('harbour')
  const web = { access: 'group', name: 'Web', groupId: work }
  captain = {
    kind: 'agent',
    ownerId: sam.ownerId,
    name: 'Release captain',
    connectionId: (await sam.post('/api/connections', web).expect(201)).body.id,
    reader: { kind: 'group', id: work },
    chatId: 'chat-1',
  }
})
afterAll(() => test.close())

async function collection(name: string): Promise<string> {
  return (await sam.post('/api/collections', { name }).expect(201)).body.id
}

async function page(title: string, body = '', parentId: string | null = null): Promise<string> {
  const created = await sam.post('/api/pages', { collectionId: harbour, parentId, title, body }).expect(201)

  return created.body.id
}

const allow = (level: string) =>
  sam.put(`/api/access/collection/${harbour}/group/${work}`, { level }).expect(200)
const bodyOf = async (id: string) => (await sam.get(`/api/pages/${id}`).expect(200)).body.body
const titles = async () =>
  (await sam.get('/api/pages').expect(200)).body.map((each: { title: string }) => each.title)
const live = async (id: string) => openLivePage(await sam.socket(`/api/live/pages/${id}`))
const suggestionsOn = async (id: string) => (await sam.get(`/api/suggestions/page/${id}`).expect(200)).body

describe('the tree', () => {
  it('keeps the order a person gives it', async () => {
    const releasing = await page('Releasing')
    await page('Architecture')
    await page('Known failures')

    await sam.patch(`/api/pages/${releasing}`, { place: { collectionId: harbour, position: 1 } }).expect(200)

    expect(await titles()).toEqual(['Architecture', 'Releasing', 'Known failures'])
  })

  it('moves a page to another collection with the pages inside it', async () => {
    const ledger = await collection('ledger')
    const releasing = await page('Releasing')
    const inside = await page('After publishing', '', releasing)

    await sam.patch(`/api/pages/${releasing}`, { place: { collectionId: ledger } }).expect(200)

    expect((await sam.get(`/api/pages/${inside}`).expect(200)).body).toMatchObject({
      collectionId: ledger,
      parentId: releasing,
    })
  })

  it('refuses to put a page inside itself', async () => {
    const releasing = await page('Releasing')
    const inside = await page('After publishing', '', releasing)

    const refused = await sam
      .patch(`/api/pages/${releasing}`, { place: { collectionId: harbour, parentId: inside } })
      .expect(409)

    expect(refused.body.code).toBe('page_inside_itself')
  })

  it('deletes a page with the pages inside it', async () => {
    const releasing = await page('Releasing')
    await page('After publishing', '', releasing)

    await sam.delete(`/api/pages/${releasing}`).expect(204)

    expect(await titles()).toEqual([])
  })

  it('orders, renames and deletes collections', async () => {
    const ledger = await collection('ledger')

    await sam.patch(`/api/collections/${ledger}`, { position: 0, name: 'Ledger' }).expect(200)
    const listed = await sam.get('/api/collections').expect(200)
    await sam.delete(`/api/collections/${ledger}`).expect(204)

    expect(listed.body.map((each: { name: string }) => each.name)).toEqual(['Ledger', 'harbour'])
    expect((await sam.get('/api/collections').expect(200)).body).toHaveLength(1)
  })

  it('is hidden from other people', async () => {
    const id = await page('Private')
    const alex = await test.person('alex')

    await alex.get('/api/pages').expect(200, [])
    await alex.get(`/api/pages/${id}`).expect(404)
    await alex.post('/api/pages', { collectionId: harbour }).expect(404)
    await alex.patch(`/api/pages/${id}`, { title: 'Mine' }).expect(404)
  })
})

describe('editing together', () => {
  it('shows typing in every other window, and saves it', async () => {
    const id = await page('Releasing', 'One')
    const [first, second] = [await live(id), await live(id)]
    await vi.waitFor(() => expect([first.text(), second.text()]).toEqual(['One', 'One']))

    first.write('One\n\nTwo')

    await vi.waitFor(() => expect(second.text()).toBe('One\n\nTwo'))
    expect(await bodyOf(id)).toBe('One\n\nTwo')
    first.close()
    second.close()
  })

  it('shows an agent’s edit in an open window, beside what the person is typing', async () => {
    await allow('edit')
    const id = await page('Releasing', 'One\n\nTwo')
    const { version } = await pages.get(captain, id)
    const window = await live(id)
    await vi.waitFor(() => expect(window.text()).toBe('One\n\nTwo'))
    window.write('One by Sam\n\nTwo')
    await vi.waitFor(async () => expect(await bodyOf(id)).toBe('One by Sam\n\nTwo'))

    const written = await pages.write(captain, id, { base: version, body: 'One\n\nTwo\n\nThree', reason: '' })

    expect(written).toMatchObject({ suggestionId: null, page: { editedByName: 'Release captain' } })
    await vi.waitFor(() => expect(window.text()).toBe('One by Sam\n\nTwo\n\nThree'))
    window.close()
  })

  it('saves what was typed just before the server stops', async () => {
    const own = await createTestApp()

    try {
      const alex = await own.person('alex')
      const collectionId = (await alex.post('/api/collections', { name: 'atlas' }).expect(201)).body.id
      const created = await alex
        .post('/api/pages', { collectionId, title: 'Rollout', body: 'One' })
        .expect(201)
      const path = `/api/live/pages/${created.body.id}`
      const [first, second] = [openLivePage(await alex.socket(path)), openLivePage(await alex.socket(path))]
      await vi.waitFor(() => expect([first.text(), second.text()]).toEqual(['One', 'One']))
      first.write('One\n\nTwo')
      await vi.waitFor(() => expect(second.text()).toBe('One\n\nTwo'))

      await own.app.close()

      const db = createDb(own.app.get<Config>(CONFIG).databaseUrl)
      const saved = await db.selectFrom('pages').select('body').where('id', '=', created.body.id).execute()
      await db.destroy()
      expect(saved).toEqual([{ body: 'One\n\nTwo' }])
    } finally {
      await own.close()
    }
  })

  it('refuses a window of another person', async () => {
    const id = await page('Private')
    const alex = await test.person('alex')
    const socket = await alex.socket(`/api/live/pages/${id}`)

    const refusal = await new Promise<Error>((resolve) => socket.on('error', resolve))

    expect(refusal.message).toContain('404')
  })

  it('tells every window what changed elsewhere', async () => {
    const socket = await sam.socket('/api/live')
    const changes: unknown[] = []
    socket.on('message', (data) => changes.push(JSON.parse(String(data))))
    await new Promise((resolve) => socket.on('open', resolve))

    const id = await page('Releasing')

    await vi.waitFor(() => expect(changes).toEqual([{ type: 'page', id, version: 1 }]))
    socket.close()
  })
})

describe('agents', () => {
  it('read a page as Markdown and write it back', async () => {
    await allow('edit')
    const id = await page('Releasing', '- [ ] Tag it')
    const read = await pages.get(captain, id)

    await pages.write(captain, id, { base: read.version, title: 'Release', body: '- [x] Tag it', reason: '' })

    expect((await sam.get(`/api/pages/${id}`).expect(200)).body).toMatchObject({
      title: 'Release',
      body: '- [x] Tag it',
      version: 2,
      editedByKind: 'agent',
    })
  })

  it('leave a paragraph the person changed too, and suggest theirs', async () => {
    await allow('edit')
    const id = await page('Releasing', 'Tag it once I agree.\n\nThen rest.')
    const read = await pages.get(captain, id)
    const window = await live(id)
    await vi.waitFor(() => expect(window.text()).not.toBe(''))
    window.write('Tag it on Monday.\n\nThen rest.')
    await vi.waitFor(async () => expect(await bodyOf(id)).toContain('Monday'))

    const written = await pages.write(captain, id, {
      base: read.version,
      body: 'Tag it when the tests pass.\n\nThen celebrate.',
      reason: 'You asked for it.',
    })

    expect(written.page.body).toBe('Tag it on Monday.\n\nThen celebrate.')
    const [suggestion] = await suggestionsOn(id)
    expect(suggestion).toMatchObject({ id: written.suggestionId, reason: 'You asked for it.' })
    await sam.post(`/api/suggestions/${suggestion.id}/decision`, { decision: 'accept' }).expect(204)
    expect(await bodyOf(id)).toBe('Tag it when the tests pass.\n\nThen celebrate.')
    window.close()
  })

  it('that may only suggest have it shown against the page as it is now', async () => {
    await allow('suggest')
    const id = await page('Releasing', 'One\n\nTwo')
    const read = await pages.get(captain, id)

    await pages.write(captain, id, { base: read.version, title: 'Release', body: 'One\n\nTwo!', reason: '' })
    const window = await live(id)
    await vi.waitFor(() => expect(window.text()).not.toBe(''))
    window.write('One by Sam\n\nTwo')
    await vi.waitFor(async () => expect(await bodyOf(id)).toBe('One by Sam\n\nTwo'))

    const [suggestion] = await suggestionsOn(id)
    const proposed = await sam.get(`/api/suggestions/${suggestion.id}/proposed`).expect(200)
    expect(proposed.body).toEqual({ title: 'Release', body: 'One by Sam\n\nTwo!' })
    window.close()
  })

  it('cannot write without access, or with only a guess at the version', async () => {
    const id = await page('Releasing', 'One')
    const write = (base: number) => pages.write(captain, id, { base, body: 'Two', reason: '' })

    await expect(write(1)).rejects.toThrow('request_access')
    await allow('edit')
    await expect(write(9)).rejects.toThrow('version')
    await expect(
      pages.create(captain, { collectionId: harbour, parentId: null, title: 'New', body: 'x' }),
    ).resolves.toMatchObject({ title: 'New' })
  })
})

describe('history', () => {
  it('joins one person’s edits made close together, and starts anew later', async () => {
    const id = await page('Releasing')
    await sam.patch(`/api/pages/${id}`, { title: 'Release' }).expect(200)
    test.clock.advance(16 * 60)
    await sam.patch(`/api/pages/${id}`, { title: 'Releases' }).expect(200)

    const versions = await sam.get(`/api/pages/${id}/versions`).expect(200)

    expect(versions.body).toMatchObject([
      { version: 2, title: 'Releases' },
      { version: 1, title: 'Release' },
    ])
  })

  it('never changes a version an agent has read', async () => {
    await allow('view')
    const id = await page('Releasing')
    await pages.get(captain, id)

    await sam.patch(`/api/pages/${id}`, { title: 'Release' }).expect(200)

    expect((await sam.get(`/api/pages/${id}/versions/1`).expect(200)).body.title).toBe('Releasing')
  })

  it('restores an old version as a new one', async () => {
    const id = await page('Releasing', 'One')
    test.clock.advance(16 * 60)
    const window = await live(id)
    await vi.waitFor(() => expect(window.text()).toBe('One'))
    window.write('Two')
    await vi.waitFor(async () => expect(await bodyOf(id)).toBe('Two'))

    await sam.post(`/api/pages/${id}/versions/1/restore`).expect(200)

    expect(await bodyOf(id)).toBe('One')
    await vi.waitFor(() => expect(window.text()).toBe('One'))
    expect((await sam.get(`/api/pages/${id}/versions`).expect(200)).body).toHaveLength(3)
    window.close()
  })
})

it('lets agents only suggest changes to a role that is added or moved below a page of the Swarm collection', async () => {
  await allow('edit')
  const team = await page('Team')
  const outside = (await sam.post('/api/pages', { collectionId: await collection('drafts') }).expect(201))
    .body.id
  await test.db.updateTable('users').set({ keepsInstructions: true }).where('id', '=', sam.ownerId).execute()
  await test.db.updateTable('collections').set({ builtin: 'swarm' }).where('id', '=', harbour).execute()
  const levelOn = async (id: string) =>
    (await sam.get(`/api/access/page/${id}`).expect(200)).body.readers.map(
      (reader: { level: string }) => reader.level,
    )

  const byPerson = await page('Tester', 'Test.', team)
  const place = { collectionId: harbour, parentId: team }
  const byAgent = (await pages.create(captain, { ...place, title: 'Writer', body: 'Write.' })).id
  await sam.patch(`/api/pages/${outside}`, { place: { ...place, position: 0 } }).expect(200)

  for (const id of [byPerson, byAgent, outside]) {
    expect(await levelOn(id)).toEqual(['suggest'])
  }

  const change = { base: 1, body: 'Do less.', reason: '' }
  expect(await pages.write(captain, byAgent, change)).toMatchObject({ suggestionId: expect.any(String) })
  expect(await bodyOf(byAgent)).toBe('Write.')
  expect(await levelOn(await page('Notes'))).toEqual(['edit'])
})

it('keeps pages that Mycelium still owns read only', async () => {
  const id = await page('All groups', 'Be brief.')
  await test.db
    .updateTable('collections')
    .set({ builtin: 'instructions' })
    .where('id', '=', harbour)
    .execute()

  await sam.patch(`/api/pages/${id}`, { title: 'Mine' }).expect(409)
  await sam.delete(`/api/pages/${id}`).expect(409)
  await sam.delete(`/api/collections/${harbour}`).expect(409)
  await sam.post('/api/pages', { collectionId: harbour }).expect(403)
  const window = await live(id)
  await vi.waitFor(() => expect(window.text()).toBe('Be brief.'))
  window.write('Be long.')
  const other = await live(id)
  await vi.waitFor(() => expect(other.text()).toBe('Be brief.'))
  window.close()
  other.close()
})
