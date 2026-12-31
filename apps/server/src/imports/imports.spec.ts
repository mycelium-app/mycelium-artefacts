import { randomUUID } from 'node:crypto'

import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ArtefactsService } from '../artefacts/artefacts.service.js'
import { ConnectionsService } from '../connections/connections.service.js'
import { DB, type Db } from '../db/database.js'
import { NETWORK, PUBLIC_KEY, signCall } from '../testing/signing.js'
import { createTestApp, type TestApp, type TestPerson } from '../testing/test-app.js'
import { TestMycelium, TOKEN } from '../testing/test-mycelium.js'
import type { ImportKind, ImportStatus } from './imports.schemas.js'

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

const start = () => sam.post('/api/import/mycelium', { token: TOKEN })
const problemsOf = ({ kinds }: ImportStatus, kind: ImportKind = 'artefacts') => kinds?.[kind].problems

async function importAll(): Promise<ImportStatus> {
  await start().expect(202)
  await reaches('done')

  return status()
}

const listed = async (path: string) => (await sam.get(path).expect(200)).body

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

    const imported = await importAll()
    expect(imported.error).toBeNull()
    expect(problemsOf(imported)).toEqual([])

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

describe('a chat of a connected Mycelium', () => {
  const MYCELIUM = 'mycelium-of-sam'
  const RUNTIME = { access: 'all_groups', name: 'Runtime', network: NETWORK, publicKey: PUBLIC_KEY }
  let trip: { id: string }
  let tokens: { person: string; network: string }

  const connect = (person: TestPerson, clientId: string, network: string) =>
    test.app.get(ConnectionsService).signInNetwork(person.ownerId, {
      clientId,
      name: clientId,
      network,
      publicKey: PUBLIC_KEY,
    })

  const opened = async (token: string, network: string) => {
    const call = { tool: 'read', args: {} }
    const signature = await signCall({
      ...call,
      network,
      now: test.clock.now(),
      group: null,
      chat: 'chat-1',
    })
    const agent = await test.app.get(ConnectionsService).agentOf(token, { ...call, signature })

    return (await test.app.get(ArtefactsService).list(agent)).map(({ id }) => id)
  }

  const runtimeOf = async (person: TestPerson): Promise<string> =>
    (await person.post('/api/connections', RUNTIME).expect(201)).body.token

  beforeEach(async () => {
    mycelium.exported.chats = [{ id: 'chat-1', title: 'Plan the trip' }]
    trip = mycelium.artefact('markdown', 'Trip', ['Boat'], {
      access: [{ chat_id: 'chat-1', level: 'edit' }],
    })
    tokens = await connect(sam, 'mycelium', MYCELIUM)
    await importAll()
  })

  it('keeps its access when it moves to another app of the same person', async () => {
    const runtime = await runtimeOf(sam)

    expect(await opened(runtime, NETWORK)).toEqual([trip.id])
    expect(await opened(runtime, NETWORK)).toEqual([trip.id])
  })

  it('keeps its access when Mycelium itself used it before the move', async () => {
    expect(await opened(tokens.network, MYCELIUM)).toEqual([trip.id])

    expect(await opened(await runtimeOf(sam), NETWORK)).toEqual([trip.id])
  })

  it('keeps its access when Mycelium signed out before the move', async () => {
    await test.app.get(ConnectionsService).revoke(tokens.person)

    expect(await opened(await runtimeOf(sam), NETWORK)).toEqual([trip.id])
  })

  it('keeps its access when Mycelium was disconnected and connects again', async () => {
    const [{ id }] = await listed('/api/connections')
    await sam.delete(`/api/connections/${id}`).expect(204)

    const { network: token } = await connect(sam, 'mycelium', MYCELIUM)

    expect(await opened(token, MYCELIUM)).toEqual([trip.id])
  })

  it('gives nothing to an app of another person that names the same chat', async () => {
    const alex = await test.person('Alex')
    await connect(alex, 'mycelium', MYCELIUM)

    expect(await opened(await runtimeOf(alex), NETWORK)).toEqual([])
    expect(await opened(tokens.network, MYCELIUM)).toEqual([trip.id])
  })

  it('gives nothing to an app that names a chat of an app other than Mycelium', async () => {
    const runtime = await runtimeOf(sam)
    expect(await opened(runtime, NETWORK)).toEqual([trip.id])

    const { network: other } = await connect(sam, 'workspaces', 'atlas')

    expect(await opened(other, 'atlas')).toEqual([])
    expect(await opened(runtime, NETWORK)).toEqual([trip.id])
  })
})

describe('what cannot be imported', () => {
  it('is listed with the reason, and the rest is imported', async () => {
    const damaged = mycelium.artefact('drawing', 'Old sketch.excalidraw', ['{"elements":'])
    damaged.versions[0]!.media_type = 'text/plain'
    const missing = mycelium.artefact('markdown', 'Lost', ['gone'])
    mycelium.files.delete(missing.versions[0]!.sha256)
    mycelium.artefact('markdown', 'Tide table', ['# Tides'])

    const problems = problemsOf(await importAll())

    expect(problems).toEqual([
      { title: 'Old sketch.excalidraw', reason: 'The file is damaged' },
      { title: 'Lost', reason: 'The file is missing' },
    ])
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

    const imported = await importAll()

    const taken = [{ title: 'Public tides', reason: 'Its public address is already used here' }]
    expect(problemsOf(imported)).toEqual(taken)
    expect(problemsOf(imported, 'publicLinks')).toEqual(taken)
    expect((await listed('/api/artefacts')).map((each: { title: string }) => each.title).toSorted()).toEqual([
      'Mine',
      'Private tides',
    ])
  })
})

describe('an artefact with a long history', () => {
  const contents = Array.from({ length: 25 }, (_, index) => `# Edit ${index + 1}`)

  it('brings its newest 20 versions with their numbers, and says how many stayed in Mycelium', async () => {
    const tides = mycelium.artefact('markdown', 'Tide table', contents)
    mycelium.artefact('markdown', 'Notes', ['# Notes'])

    const imported = await importAll()

    expect(problemsOf(imported)).toEqual([])
    expect(imported.olderVersionsLeft).toBe(5)
    expect(mycelium.filesRead).toHaveLength(21)
    expect((await listed(`/api/artefacts/${tides.id}`)).latestVersion).toBe(25)
    const versions = await listed(`/api/artefacts/${tides.id}/versions`)
    expect(versions.map(({ version }: { version: number }) => version)).toEqual(
      Array.from({ length: 20 }, (_, index) => 25 - index),
    )

    for (const version of [6, 15, 25]) {
      const shown = await sam.get(`/api/artefacts/${tides.id}/versions/${version}/content`).expect(200)
      expect(shown.text).toBe(`# Edit ${version}`)
    }
  })

  it('is not read again when nothing changed', async () => {
    mycelium.artefact('markdown', 'Tide table', contents)
    await importAll()
    mycelium.filesRead.length = 0

    expect(problemsOf(await importAll())).toEqual([])
    expect(mycelium.filesRead).toEqual([])
  })

  it('is read at most six files at a time, together with the others', async () => {
    let release = () => {}
    mycelium.delay = new Promise((resolve) => (release = resolve))
    mycelium.artefact('markdown', 'Tide table', contents)
    mycelium.artefact(
      'markdown',
      'Harbour log',
      contents.map((content) => `${content} of the log`),
    )

    await start().expect(202)
    await vi.waitFor(() => expect(mycelium.filesRead).toHaveLength(6))
    release()
    await reaches('done')

    expect(mycelium.mostFilesAtOnce).toBe(6)
  })

  it('reads an artboard that several versions share once', async () => {
    const html = mycelium.file('<h1>Failed deliveries</h1>')
    const design = (name: string) =>
      JSON.stringify({
        pages: [{ id: 'p1', items: [{ id: 'a1', type: 'artboard', name, html_sha256: html }] }],
      })
    mycelium.artefact('design', 'Webhook screens', ['One', 'Two', 'Three'].map(design))

    expect(problemsOf(await importAll())).toEqual([])
    expect(mycelium.filesRead.filter((sha256) => sha256 === html)).toHaveLength(1)
  })
})

describe('an artefact that is here without a record of its import', () => {
  const forget = (id: string) =>
    test.app.get<Db>(DB).deleteFrom('importedItems').where('sourceId', '=', id).execute()

  it('is recognised and recorded without reading a file', async () => {
    const tides = mycelium.artefact('markdown', 'Tide table', ['# One', '# Two'], {
      data: [{ key: 'votes', value: 2, updated_at: '2026-11-05T09:00:00Z' }],
    })
    await importAll()
    await forget(tides.id)
    mycelium.filesRead.length = 0

    expect(problemsOf(await importAll())).toEqual([])
    expect(mycelium.filesRead).toEqual([])
    expect(await listed(`/api/artefacts/${tides.id}/versions`)).toHaveLength(2)

    tides.title = 'Tides'
    expect(problemsOf(await importAll())).toEqual([])
    expect((await listed(`/api/artefacts/${tides.id}`)).title).toBe('Tides')
  })

  it('is refused when it was changed here', async () => {
    const tides = mycelium.artefact('markdown', 'Tide table', ['# One'])
    await importAll()
    await forget(tides.id)
    await sam.patch(`/api/artefacts/${tides.id}`, { title: 'My tides' }).expect(200)

    expect(problemsOf(await importAll())).toEqual([
      { title: 'Tide table', reason: 'Its ID is already used here' },
    ])
    expect((await listed(`/api/artefacts/${tides.id}`)).title).toBe('My tides')
  })

  it('is refused when its ID belongs to something else here', async () => {
    const { body: mine } = await sam
      .post('/api/artefacts', { kind: 'markdown', title: 'Tide table', content: '# Mine' })
      .expect(201)
    const alex = await test.person('Alex')
    const { body: theirs } = await alex
      .post('/api/artefacts', { kind: 'markdown', title: 'Boats', content: '# Boats' })
      .expect(201)
    mycelium.artefact('markdown', 'Tide table', ['# Mine'], { id: mine.id })
    mycelium.artefact('markdown', 'Boats', ['# Boats'], { id: theirs.id })

    const reason = 'Its ID is already used here'
    expect(problemsOf(await importAll())).toEqual([
      { title: 'Tide table', reason },
      { title: 'Boats', reason },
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
    const again = await importAll()
    expect(problemsOf(again)).toEqual([])
    expect(problemsOf(again, 'pages')).toEqual([])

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
    const again = await importAll()

    expect(problemsOf(again)).toEqual([
      { title: 'Tides', reason: 'It was changed here since the last import' },
      { title: 'Older notes', reason: 'It was deleted here' },
    ])
    expect(problemsOf(again, 'pages')).toEqual([
      { title: 'Releasing', reason: 'It was changed here since the last import' },
    ])
    expect((await listed('/api/artefacts'))[0].title).toBe('My tides')
  })
})

it('lets Mycelium be changed again when the import fails, and can be tried again', async () => {
  mycelium.artefact('markdown', 'Tide table', ['# Tides'])
  mycelium.isFailing = true

  await start().expect(202)
  await vi.waitFor(async () => expect((await status()).error).toContain('Mycelium answered with an error'))

  expect(mycelium.freezes).toEqual([true, false])
  mycelium.isFailing = false
  await importAll()
  expect(await listed('/api/artefacts')).toHaveLength(1)
})

describe('while it runs and after', () => {
  it('counts each kind', async () => {
    const page = { layer: null, position: 0 }
    mycelium.exported.collections.push({
      id: 'instructions',
      name: 'Instructions',
      builtin: 'instructions',
      position: 1,
      access: [],
    })
    mycelium.page(GUIDE, 'Releasing', 'Tag it.', page)
    mycelium.page('instructions', 'All groups', 'Be brief.', { layer: 'all_groups' })
    mycelium.artefact('markdown', 'Tide table', ['# Tides'], { public: true })
    mycelium.artefact('drawing', 'Old sketch', ['{"elements":'])

    expect((await start().expect(202)).body).toEqual({
      state: 'importing',
      kinds: null,
      olderVersionsLeft: 0,
      error: null,
    })
    await reaches('done')

    expect(await status()).toMatchObject({
      error: null,
      kinds: {
        artefacts: { total: 2, done: 2, problems: [{ title: 'Old sketch', reason: 'The file is damaged' }] },
        pages: { total: 1, done: 1, problems: [] },
        instructions: { total: 1, done: 1, problems: [] },
        publicLinks: { total: 1, done: 1, problems: [] },
      },
    })
    expect(mycelium.freezes).toEqual([true])
    expect(await listed('/api/artefacts')).toHaveLength(1)
  })

  it('brings the history of an assistant whose instructions are already here', async () => {
    const { network } = await test.app.get(ConnectionsService).signInNetwork(sam.ownerId, {
      clientId: 'mycelium',
      name: 'Mycelium',
      network: NETWORK,
      publicKey: PUBLIC_KEY,
    })
    await request(test.server)
      .put('/api/connected-app/groups')
      .set('Authorization', `Bearer ${network}`)
      .send({ groups: [], assistants: [{ id: 'a-tides', name: 'Tides', text: 'Watch the tide.' }] })
      .expect(200)
    mycelium.exported.collections.push({
      id: 'instructions',
      name: 'Instructions',
      builtin: 'instructions',
      position: 1,
      access: [],
    })
    const author = { kind: 'person', name: 'Sam' } as const
    mycelium.page('instructions', 'Tides', 'Watch the tide.', {
      layer: 'assistant:a-tides',
      versions: [{ title: 'Tides', body: 'Watch.', author, created_at: '2026-11-02T09:00:00Z' }],
    })

    await start().expect(202)
    await reaches('done')

    expect(problemsOf(await status(), 'instructions')).toEqual([])
    const pages = (await listed('/api/pages')).filter((page: { title: string }) => page.title === 'Tides')
    expect(pages).toHaveLength(1)
    expect(await listed(`/api/pages/${pages[0].id}/versions`)).toHaveLength(2)
  })

  it('stops when it is cancelled, and a later one carries on', async () => {
    for (const title of ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight']) {
      mycelium.artefact('markdown', title, [`# ${title}`])
    }

    let release = () => {}
    mycelium.delay = new Promise((resolve) => (release = resolve))
    await start().expect(202)
    await vi.waitFor(async () => expect((await status()).kinds?.artefacts.total).toBe(8))
    await start().expect(409)
    const stopped = sam.delete('/api/import').expect(204)
    const answered = stopped.then(() => mycelium.freezes)
    await vi.waitFor(async () => expect((await status()).state).toBe('importing'))
    setTimeout(release, 50)

    expect(await answered).toEqual([true, false])
    expect((await status()).state).toBe('signed_out')
    expect((await listed('/api/artefacts')).length).toBeLessThan(8)

    await start().expect(202)
    await reaches('done')
    expect(problemsOf(await status())).toEqual([])
    expect(await listed('/api/artefacts')).toHaveLength(8)
  })

  it('carries on after Mycelium refused the token halfway through an artefact, with every version once', async () => {
    const kit = mycelium.artefact('design_system', 'Harbour kit', ['{"colors":[]}'])
    const contents = ['# One', '# Two', '# Three', '# Four']
    const tides = mycelium.artefact('markdown', 'Tide table', contents)
    mycelium.filesUntilTokenIsRefused = 3

    await start().expect(202)
    await vi.waitFor(async () =>
      expect(await status()).toMatchObject({
        state: 'signed_out',
        error: 'Mycelium no longer allows this import. Start it again.',
      }),
    )
    expect((await listed('/api/artefacts')).map(({ id }: { id: string }) => id)).toEqual([kit.id])

    mycelium.filesUntilTokenIsRefused = Infinity
    expect(problemsOf(await importAll())).toEqual([])

    expect(await listed('/api/artefacts')).toHaveLength(2)
    expect(await listed(`/api/artefacts/${kit.id}/versions`)).toHaveLength(1)
    const versions = await listed(`/api/artefacts/${tides.id}/versions`)
    expect(versions.map(({ version }: { version: number }) => version)).toEqual([4, 3, 2, 1])

    for (const [index, content] of contents.entries()) {
      const shown = await sam.get(`/api/artefacts/${tides.id}/versions/${index + 1}/content`).expect(200)
      expect(shown.text).toBe(content)
    }
  })

  it('says why it failed, once Mycelium can be changed again', async () => {
    await sam.post('/api/import/mycelium', { token: 'wrong' }).expect(202)

    await vi.waitFor(async () =>
      expect(await status()).toMatchObject({
        state: 'signed_out',
        error: 'Mycelium no longer allows this import. Start it again.',
      }),
    )
  })

  it('keeps the access of a chat that already called, when it is imported again', async () => {
    mycelium.exported.chats = [{ id: 'chat-1', title: 'Plan the trip' }]
    const trip = mycelium.artefact('markdown', 'Trip', ['Boat'], {
      access: [{ chat_id: 'chat-1', level: 'edit' }],
    })
    const connections = test.app.get(ConnectionsService)
    const { network: token } = await connections.signInNetwork(sam.ownerId, {
      clientId: 'mycelium',
      name: 'Mycelium',
      network: NETWORK,
      publicKey: PUBLIC_KEY,
    })
    const readable = async () => {
      const call = { tool: 'read', args: {} }
      const signature = await signCall({ ...call, now: test.clock.now(), group: null, chat: 'chat-1' })
      const agent = await connections.agentOf(token, { ...call, signature })

      return (await test.app.get(ArtefactsService).list(agent)).map(({ id }) => id)
    }
    await start().expect(202)
    await reaches('done')
    expect(await readable()).toEqual([trip.id])

    const boats = mycelium.artefact('markdown', 'Boats', ['Two'], {
      access: [{ chat_id: 'chat-1', level: 'view' }],
    })
    await start().expect(202)
    await reaches('done')

    expect((await readable()).toSorted()).toEqual([trip.id, boats.id].toSorted())
  })
})

it('is refused when the server has no Mycelium', async () => {
  const other = await createTestApp()
  const alex = await other.person('Alex')

  await alex.post('/api/import/mycelium', { token: TOKEN }).expect(409)
  await other.close()
})
