import { randomUUID } from 'node:crypto'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ArtefactsService } from '../artefacts/artefacts.service.js'
import { ConnectionsService } from '../connections/connections.service.js'
import { NETWORK, PUBLIC_KEY, signCall } from '../testing/signing.js'
import { createTestApp, type TestApp, type TestPerson } from '../testing/test-app.js'
import { TestMycelium } from '../testing/test-mycelium.js'
import type { ImportStatus } from './imports.schemas.js'

const WORK = 'work'
const GUIDE = randomUUID()

let mycelium: TestMycelium
let test: TestApp
let sam: TestPerson

beforeEach(async () => {
  mycelium = await TestMycelium.start()
  mycelium.exported.groups = [
    { id: WORK, name: 'Work' },
    { id: 'home', name: 'Home' },
  ]
  mycelium.exported.collections = [
    {
      id: GUIDE,
      name: 'harbour',
      builtin: null,
      position: 0,
      access: [{ group_id: WORK, level: 'edit' }],
    },
  ]
  test = await createTestApp({ MYCELIUM_URL: mycelium.url })
  sam = await test.person('Sam')
})

afterEach(async () => {
  await test.close()
  await mycelium.close()
})

const status = async (): Promise<ImportStatus> => (await sam.get('/api/import').expect(200)).body
const reaches = (state: ImportStatus['state']) =>
  vi.waitFor(async () => expect((await status()).state).toBe(state), { timeout: 5000 })

async function read(): Promise<ImportStatus> {
  mycelium.isAllowed = true
  await sam.post('/api/import/sign-in').expect(200)
  await reaches('ready')

  return status()
}

async function importAll(): Promise<ImportStatus> {
  await read()
  await sam.post('/api/import').expect(202)
  await reaches('done')

  return status()
}

const listed = async (path: string) => (await sam.get(path).expect(200)).body

it('waits for the person to allow it in Mycelium, then counts what is there', async () => {
  mycelium.artefact('markdown', 'Tide table', ['# Tides'], {
    public: true,
    comments: [
      {
        id: randomUUID(),
        body: 'Check March.',
        anchor: null,
        resolved: false,
        author: { kind: 'person', name: 'Sam' },
        created_at: '2026-11-03T10:00:00Z',
      },
    ],
  })
  mycelium.page(GUIDE, 'Releasing', 'Push one tag.')

  const { body } = await sam.post('/api/import/sign-in').expect(200)

  expect(body).toMatchObject({ state: 'waiting', signInUrl: `${mycelium.url}/approve?code=BCDF-GHJK` })
  await sam.post('/api/import').expect(409)
  mycelium.isAllowed = true
  await reaches('ready')
  expect(await status()).toMatchObject({
    counts: { artefacts: 1, pages: 1, comments: 1, publicLinks: 1 },
    problems: [],
  })
  expect(await listed('/api/artefacts')).toEqual([])
  expect(mycelium.freezes).toEqual([])
})

describe('an import', () => {
  it('keeps IDs, versions, authors, comments, page data, access and addresses', async () => {
    mycelium.exported.chats = [{ id: 'chat-1', title: 'Plan the trip' }]
    const kit = mycelium.artefact('design_system', 'Harbour kit', [
      '{"colors":[{"name":"Sea","token":"sea","value":"#024"}]}',
    ])
    const html = mycelium.file('<h1>Failed deliveries</h1>')
    const design = mycelium.artefact(
      'design',
      'Webhook retry screens',
      [
        JSON.stringify({
          pages: [{ id: 'p1', items: [{ id: 'a1', type: 'artboard', html: '<h1>Old</h1>' }] }],
        }),
        JSON.stringify({ pages: [{ id: 'p1', items: [{ id: 'a1', type: 'artboard', html_sha256: html }] }] }),
      ],
      {
        address: 'webhook-screens',
        public: true,
        design_system_id: kit.id,
        access: [
          { group_id: WORK, level: 'edit' },
          { chat_id: 'chat-1', level: 'view' },
        ],
        data: [{ key: 'votes', value: { a: 2 }, updated_at: '2026-11-05T09:00:00Z' }],
        comments: [
          {
            id: randomUUID(),
            body: 'Larger, please.',
            anchor: { artboard: 'a1' },
            resolved: true,
            author: { kind: 'person', name: 'Alex' },
            created_at: '2026-11-03T10:00:00Z',
          },
        ],
      },
    )

    expect(await importAll()).toMatchObject({ problems: [], error: null })

    const { body: saved } = await sam.get(`/api/artefacts/${design.id}`).expect(200)
    const [work] = await listed('/api/groups')
    expect(saved).toMatchObject({
      title: 'Webhook retry screens',
      latestVersion: 2,
      designSystemId: kit.id,
      address: 'webhook-screens',
      isPublic: true,
      groupIds: [work.id],
      createdByName: 'Tidy the harbour',
      updatedAt: '2026-11-03T09:00:00.000Z',
    })
    expect((await listed(`/api/artefacts/${design.id}/versions`)).map((each: object) => each)).toMatchObject([
      { version: 2, authorKind: 'person', createdAt: '2026-11-03T09:00:00.000Z' },
      { version: 1, authorKind: 'agent' },
    ])
    expect(await listed(`/api/comments/artefact/${design.id}`)).toMatchObject([
      { body: 'Larger, please.', authorName: 'Alex', resolved: true, anchor: { artboard: 'a1' } },
    ])
    expect(await listed(`/api/artefacts/${design.id}/data`)).toMatchObject([
      { key: 'votes', value: { a: 2 } },
    ])
    expect(
      (await listed(`/api/access/artefact/${design.id}`)).readers.map((each: object) => each),
    ).toMatchObject([
      { name: 'Work', level: 'edit' },
      { name: 'Plan the trip', level: 'view' },
    ])
  })

  it('keeps the tree of pages, and what pages show', async () => {
    const tides = mycelium.artefact('markdown', 'Tide table', ['# Tides'])
    const below = randomUUID()
    const above = randomUUID()
    mycelium.page(GUIDE, 'After publishing', 'Watch it.', { id: below, parent_id: above, position: 1 })
    mycelium.page(GUIDE, 'Releasing', `See [After](page:${below}).\n\n![Tides](artefact:${tides.id})`, {
      id: above,
      access: [{ group_id: 'home', level: 'suggest' }],
    })

    await importAll()

    const pages = await listed('/api/pages')
    expect(pages).toMatchObject([
      { id: above, title: 'Releasing', followsCollection: false, collectionId: GUIDE, editedByName: 'Sam' },
      { id: below, title: 'After publishing', followsCollection: true, parentId: above },
    ])
    expect((await listed(`/api/pages/${above}`)).body).toContain(`(artefact:${tides.id})`)
  })

  it('puts instructions in their own collection, with their history', async () => {
    mycelium.exported.collections.push({
      id: 'instructions',
      name: 'Instructions',
      builtin: 'instructions',
      position: 1,
      access: [{ group_id: WORK, level: 'suggest' }],
    })
    mycelium.page('instructions', 'All groups', 'Be brief.', {
      id: 'instructions:all_groups',
      layer: 'all_groups',
      versions: [
        {
          title: 'All groups',
          body: 'Be long.',
          author: { kind: 'person', name: 'Sam' },
          created_at: '2026-10-01T09:00:00Z',
        },
      ],
    })

    await importAll()
    await importAll()

    const [page, ...others] = await listed('/api/pages')
    expect(others).toEqual([])
    expect(page).toMatchObject({ title: 'All groups', isReadOnly: true, version: 2 })
    expect((await listed(`/api/pages/${page.id}/versions/1`)).body).toBe('Be long.')
  })

  it('makes Mycelium read-only first, and uses a group that is already here', async () => {
    await sam.post('/api/groups', { name: 'work' }).expect(201)

    await importAll()

    expect((await listed('/api/groups')).map((group: { name: string }) => group.name)).toEqual([
      'work',
      'Home',
    ])
    expect(mycelium.freezes).toEqual([true])
  })

  it('gives a chat the access it had when its app calls again', async () => {
    mycelium.exported.chats = [{ id: 'chat-1', title: 'Plan the trip' }]
    const trip = mycelium.artefact('markdown', 'Trip', ['Boat'], {
      access: [{ chat_id: 'chat-1', level: 'edit' }],
    })
    await importAll()
    const runtime = { access: 'all_groups', name: 'Runtime', network: NETWORK, publicKey: PUBLIC_KEY }
    const { body: connection } = await sam.post('/api/connections', runtime).expect(201)
    const call = { tool: 'read', args: {} }
    const signature = await signCall({ ...call, now: test.clock.now(), group: null, chat: 'chat-1' })

    const agent = await test.app.get(ConnectionsService).agentOf(connection.token, { ...call, signature })

    expect(await test.app.get(ArtefactsService).list(agent)).toMatchObject([{ id: trip.id }])
  })
})

describe('what cannot be imported', () => {
  it('is listed before the import with a download, and the rest is imported', async () => {
    const damaged = mycelium.artefact('drawing', 'Old sketch.excalidraw', ['{"elements":'])
    damaged.versions[0]!.media_type = 'text/plain'
    const missing = mycelium.artefact('markdown', 'Lost', ['gone'])
    mycelium.files.delete(missing.versions[0]!.sha256)
    mycelium.artefact('markdown', 'Tide table', ['# Tides'])

    const { problems } = await read()

    expect(problems).toHaveLength(2)
    expect(problems).toContainEqual({
      id: damaged.id,
      title: 'Old sketch.excalidraw',
      reason: 'The file is damaged',
      canDownload: true,
    })
    expect(problems).toContainEqual({
      id: missing.id,
      title: 'Lost',
      reason: 'The file is missing',
      canDownload: false,
    })
    const { headers, text } = await sam.get(`/api/import/files/${damaged.id}`).expect(200)
    expect(headers['content-disposition']).toContain('Old sketch.excalidraw')
    expect(text).toBe('{"elements":')

    await sam.post('/api/import').expect(202)
    await reaches('done')
    expect((await listed('/api/artefacts')).map((each: { title: string }) => each.title)).toEqual([
      'Tide table',
    ])
  })

  it('includes a public link whose address is used here', async () => {
    const { body: mine } = await sam
      .post('/api/artefacts', { kind: 'markdown', title: 'Mine', content: 'x' })
      .expect(201)
    await sam.put(`/api/addresses/artefact/${mine.id}`, { name: 'tides', isPublic: true }).expect(200)
    mycelium.artefact('markdown', 'Public tides', ['a'], { address: 'tides', public: true })
    mycelium.artefact('markdown', 'Private tides', ['b'], { address: 'tides' })

    const { problems } = await importAll()

    expect(problems).toMatchObject([
      { title: 'Public tides', reason: 'Its public address is already used here' },
    ])
    expect((await listed('/api/artefacts')).map((each: { title: string }) => each.title).toSorted()).toEqual([
      'Mine',
      'Private tides',
    ])
  })
})

describe('importing again', () => {
  it('adds what is new and brings changes over', async () => {
    const tides = mycelium.artefact('markdown', 'Tide table', ['# Tides'])
    const page = mycelium.page(GUIDE, 'Releasing', 'Push one tag.')
    await importAll()
    await sam.put(`/api/stars/artefact/${tides.id}`).expect(204)

    tides.title = 'Tides'
    tides.versions.push({ ...tides.versions[0]!, version: 2, sha256: mycelium.file('# New') })
    page.body = 'Push two tags.'
    mycelium.artefact('markdown', 'Notes', ['n'])
    expect((await importAll()).problems).toEqual([])

    expect(await listed(`/api/artefacts/${tides.id}`)).toMatchObject({
      title: 'Tides',
      latestVersion: 2,
      isStarred: true,
    })
    expect((await listed(`/api/pages/${page.id}`)).body).toBe('Push two tags.')
    expect(await listed('/api/artefacts')).toHaveLength(2)
  })

  it('never replaces what was changed or deleted here', async () => {
    const tides = mycelium.artefact('markdown', 'Tide table', ['# Tides'])
    const notes = mycelium.artefact('markdown', 'Notes', ['n'])
    const page = mycelium.page(GUIDE, 'Releasing', 'Push one tag.')
    await importAll()

    await sam.patch(`/api/artefacts/${tides.id}`, { title: 'My tides' }).expect(200)
    await sam.patch(`/api/pages/${page.id}`, { title: 'My releases' }).expect(200)
    await sam.delete(`/api/artefacts/${notes.id}`).expect(204)
    tides.title = 'Tides'
    notes.title = 'Older notes'
    page.body = 'Push two tags.'
    const { problems } = await importAll()

    expect(problems.map(({ title, reason }) => `${title}: ${reason}`).toSorted()).toEqual([
      'Older notes: It was deleted here',
      'Releasing: It was changed here since the last import',
      'Tides: It was changed here since the last import',
    ])
    expect((await listed('/api/artefacts'))[0].title).toBe('My tides')
  })
})

it('lets Mycelium be changed again when the import fails, and can be tried again', async () => {
  mycelium.artefact('markdown', 'Tide table', ['# Tides'])
  await read()
  mycelium.artefact('markdown', 'Added since', ['# Later'])
  mycelium.isFailing = true

  await sam.post('/api/import').expect(202)
  await vi.waitFor(async () => expect((await status()).error).toContain('Mycelium answered with an error'))

  expect(mycelium.freezes).toEqual([true, false])
  mycelium.isFailing = false
  await sam.post('/api/import').expect(202)
  await reaches('done')
  expect(await listed('/api/artefacts')).toHaveLength(2)
})

it('is not offered when the server has no Mycelium', async () => {
  const other = await createTestApp()
  const alex = await other.person('Alex')

  expect((await alex.get('/api/settings').expect(200)).body.canImport).toBe(false)
  await alex.post('/api/import/sign-in').expect(409)
  await other.close()
})
