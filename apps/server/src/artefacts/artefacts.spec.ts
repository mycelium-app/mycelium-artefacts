import { once } from 'node:events'
import { type AddressInfo, connect } from 'node:net'

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { AccessService } from '../access/access.service.js'
import type { Agent, Reader } from '../auth/actor.js'
import { ConnectionsRepository } from '../connections/connections.repository.js'
import type { Change } from '../events/events.service.js'
import { EventsService } from '../events/events.service.js'
import { createTestApp, ORIGIN, type TestApp, type TestPerson } from '../testing/test-app.js'
import { ArtefactsService } from './artefacts.service.js'

let test: TestApp
let artefacts: ArtefactsService
let sam: TestPerson
let work: string
let people = 0

beforeAll(async () => {
  test = await createTestApp()
  artefacts = test.app.get(ArtefactsService)
})
beforeEach(async () => {
  sam = await test.person(`sam-${(people += 1)}`)
  work = (await sam.post('/api/groups', { name: 'Work' }).expect(201)).body.id
})
afterAll(() => test.close())

async function agent(reader: Reader = { kind: 'group', id: work }): Promise<Agent> {
  const { body } = await sam
    .post('/api/connections', { access: 'group', name: 'Web', groupId: work })
    .expect(201)

  return {
    kind: 'agent',
    ownerId: sam.ownerId,
    name: 'Release captain',
    connectionId: body.id,
    reader,
    chatId: 'chat-1',
  }
}

async function create(kind: string, content?: string): Promise<string> {
  return (await sam.post('/api/artefacts', { kind, title: 'Login screens', content }).expect(201)).body.id
}

const save = (id: string, content: string | object, base: number, more = '') =>
  sam
    .post(`/api/artefacts/${id}/versions?base=${base}${more}`)
    .type('application/octet-stream')
    .send(typeof content === 'string' ? content : JSON.stringify(content))
const readText = async (id: string, version: number) =>
  (await sam.get(`/api/artefacts/${id}/versions/${version}/content`).expect(200)).text
const setLevel = (id: string, level: string) =>
  sam.put(`/api/access/artefact/${id}/group/${work}`, { level }).expect(200)
const artboard = (id: string, html: string) => ({
  id,
  type: 'artboard',
  name: id,
  x: 0,
  y: 0,
  w: 360,
  h: 800,
  html,
})
const design = (...items: object[]) => ({ pages: [{ id: 'p1', name: 'Page 1', items }] })

async function readDesign(id: string, version: number, query = '') {
  const { body } = await sam
    .get(`/api/artefacts/${id}/versions/${version}/content${query}`)
    .buffer()
    .parse((response, done) => {
      let text = ''
      response.on('data', (chunk: Buffer) => (text += chunk.toString()))
      response.on('end', () => done(null, JSON.parse(text)))
    })
    .expect(200)

  return body
}

describe('making artefacts', () => {
  it.each([
    'design',
    'page',
    'markdown',
    'drawing',
    'typst',
    'doc',
    'slides',
    'dashboard',
    'motion',
    'design_system',
  ])('starts an empty %s that can be opened', async (kind) => {
    const id = await create(kind)

    const listed = await sam.get('/api/artefacts').expect(200)

    expect(listed.body).toMatchObject([
      { id, kind, title: 'Login screens', latestVersion: 1, groupIds: [], isPublic: false },
    ])
    await sam.get(`/api/artefacts/${id}/versions/1/content`).expect(200)
  })

  it('answers an upload that is too large', async () => {
    const refused = await sam
      .post('/api/artefacts/upload?title=Film&mediaType=video/mp4')
      .type('application/octet-stream')
      .send(Buffer.alloc(60 * 1024 * 1024))
      .expect(413)

    expect(refused.body.code).toBe('too_large')
  })

  it('saves nothing of an upload that breaks off', async () => {
    if (!test.server.listening) {
      await once(test.server.listen(0), 'listening')
    }

    const { port } = test.server.address() as AddressInfo
    const upload = connect(port, '127.0.0.1')
    const received = once(test.server, 'request')
    upload.write(
      [
        'POST /api/artefacts/upload?title=Half&mediaType=text/plain HTTP/1.1',
        'Host: artefacts.test',
        `Origin: ${ORIGIN}`,
        `Cookie: ${sam.cookie}`,
        'Content-Type: application/octet-stream',
        'Content-Length: 100',
        '',
        'only the first part',
      ].join('\r\n'),
    )
    const [, response] = await received
    const ended = once(response, 'close')
    upload.destroy()
    await ended

    expect((await sam.get('/api/artefacts').expect(200)).body).toEqual([])
  })

  it('keeps an uploaded file as it is, and serves it where its scripts cannot run', async () => {
    const bytes = Buffer.from([0, 255, 1, 254])

    const created = await sam
      .post('/api/artefacts/upload?title=Hosting%20quote.pdf&mediaType=application/pdf')
      .type('application/octet-stream')
      .send(bytes)
      .expect(201)
    const served = await sam.get(`/api/artefacts/${created.body.id}/versions/1/content`).buffer().expect(200)

    expect(created.body).toMatchObject({ kind: 'file', mediaType: 'application/pdf', size: 4 })
    expect(served.body).toEqual(bytes)
    expect(served.headers).toMatchObject({
      'content-type': 'application/pdf',
      'content-security-policy': 'sandbox',
      'x-content-type-options': 'nosniff',
    })
  })

  it.each([
    ['slides', '{"slides":[]}', 'slides list'],
    ['doc', '{"blocks":[{"type":"table","spans":[]}]}', 'blocks list'],
    ['design', 'not JSON', 'pages list'],
    ['design_system', '{"colors":[{"token":"a b","value":"red"}]}', 'token name'],
  ])('says what is wrong with a broken %s', async (kind, content, message) => {
    const refused = await sam.post('/api/artefacts', { kind, title: 'Broken', content }).expect(400)

    expect(refused.body.message).toContain(message)
  })

  it('completes a Grafana dashboard that has no ids or positions', async () => {
    const id = await create(
      'dashboard',
      JSON.stringify({ __inputs: [], panels: [{ type: 'stat' }, { type: 'table', id: 4 }] }),
    )

    const saved = await readDesign(id, 1)

    expect(saved).toMatchObject({
      schemaVersion: 39,
      panels: [
        { id: 5, gridPos: { x: 0 } },
        { id: 4, gridPos: { x: 8 } },
      ],
    })
    expect(saved).not.toHaveProperty('__inputs')
  })

  it('hides them from other people', async () => {
    const id = await create('markdown', '# Private')
    const alex = await test.person('alex')

    await alex.get('/api/artefacts').expect(200, [])
    await alex.get(`/api/artefacts/${id}`).expect(404)
    await alex.get(`/api/artefacts/${id}/versions/1/content`).expect(404)
    await alex.delete(`/api/artefacts/${id}`).expect(404)
  })
})

describe('versions', () => {
  it('adds one per save, with its note, and tells open windows', async () => {
    const id = await create('markdown', 'One')
    const changes: Change[] = []
    const watching = test.app
      .get(EventsService)
      .of(sam.ownerId)
      .subscribe((change) => changes.push(change))

    await save(id, 'Two', 1, '&note=Shorter').expect(201)
    watching.unsubscribe()

    const versions = await sam.get(`/api/artefacts/${id}/versions`).expect(200)
    expect(versions.body).toMatchObject([
      { version: 2, note: 'Shorter', authorKind: 'person' },
      { version: 1, note: null },
    ])
    expect(await readText(id, 1)).toBe('One')
    expect(changes).toEqual([{ type: 'artefact', id, version: 2 }])
  })

  it('does not add one when nothing changed', async () => {
    const id = await create('markdown', 'One')

    const saved = await save(id, 'One', 1).expect(201)

    expect(saved.body.artefact.latestVersion).toBe(1)
  })

  it('refuses a save that would undo a newer one', async () => {
    const id = await create('markdown', 'One')
    await save(id, 'Two', 1).expect(201)

    const refused = await save(id, 'Three', 1).expect(409)

    expect(refused.body).toMatchObject({ code: 'changed_since' })
    expect(await readText(id, 2)).toBe('Two')
  })

  it('restores an old one as a new version', async () => {
    const id = await create('markdown', 'One')
    await save(id, 'Two', 1).expect(201)

    await sam.post(`/api/artefacts/${id}/versions/1/restore`).expect(201)

    expect(await readText(id, 3)).toBe('One')
  })

  it('keeps every one of several saves of a design made at once', async () => {
    const id = await create('design')

    await Promise.all(
      ['a1', 'a2', 'a3', 'a4'].map((name) => save(id, design(artboard(name, `<p>${name}`)), 1).expect(201)),
    )

    const saved = await readDesign(id, 5)
    expect(saved.pages[0].items.map((item: { html: string }) => item.html).sort()).toEqual([
      '<p>a1',
      '<p>a2',
      '<p>a3',
      '<p>a4',
    ])
  })
})

describe('designs', () => {
  it('lets the editor save artboards it did not change by reference', async () => {
    const id = await create('design', JSON.stringify(design(artboard('a1', '<p>One'))))
    const opened = await readDesign(id, 1, '?references=true')
    const [{ html, ...reference }] = opened.pages[0].items

    await save(id, design({ ...reference, x: 80 }), 1).expect(201)

    expect(html).toBe('<p>One')
    expect((await readDesign(id, 2)).pages[0].items).toEqual([{ ...artboard('a1', '<p>One'), x: 80 }])
  })

  it('refuses a reference to HTML from another design', async () => {
    const other = await create('design', JSON.stringify(design(artboard('a1', '<p>Secret'))))
    const opened = await readDesign(other, 1, '?references=true')
    const { html: _, ...reference } = opened.pages[0].items[0]
    const id = await create('design')

    await save(id, design(reference), 1).expect(400)
  })

  it('gives an artboard the tokens of its design system', async () => {
    const system = await create(
      'design_system',
      JSON.stringify({ colors: [{ token: 'brand', value: '#285' }] }),
    )
    const id = (
      await sam
        .post('/api/artefacts', { kind: 'design', title: 'Harbour', designSystemId: system })
        .expect(201)
    ).body.id

    await artefacts.setArtboard(sam, id, { html: '<html><head></head><p>Hello' })

    expect((await readDesign(id, 2)).pages[0].items[0].html).toBe(
      '<html><head><style data-design-system>:root{--brand:#285;}</style></head><p>Hello',
    )
  })

  it('accepts only a design system as one', async () => {
    const id = await create('design')

    await sam.patch(`/api/artefacts/${id}`, { designSystemId: await create('markdown') }).expect(400)
  })
})

describe('agents', () => {
  it('can edit what they made, and the rest of their group too', async () => {
    const captain = await agent()
    const made = await artefacts.create(captain, {
      kind: 'markdown',
      title: 'Notes',
      collectionId: null,
      designSystemId: null,
      content: Buffer.from('One'),
    })

    const saved = await artefacts.save({ ...captain, name: 'Archivist' }, made.id, Buffer.from('Two'), {
      base: 1,
      note: null,
    })

    expect(made).toMatchObject({ groupIds: [work], chatId: 'chat-1', createdByName: 'Release captain' })
    expect(saved).toMatchObject({ outcome: 'saved', artefact: { editedByName: 'Archivist' } })
  })

  it('see only what their group may open', async () => {
    const captain = await agent()
    const id = await create('markdown', 'One')

    expect(await artefacts.list(captain)).toEqual([])
    await expect(artefacts.content(captain, id, 'latest')).rejects.toThrow('request_access')

    await setLevel(id, 'view')

    expect(await artefacts.list(captain)).toMatchObject([{ id }])
    await expect(artefacts.save(captain, id, Buffer.from('x'), { base: 1, note: null })).rejects.toThrow(
      'change',
    )
  })

  it('in No Group keep what they make to their own chat, until a person lets another chat in', async () => {
    const chats = test.app.get(ConnectionsRepository)
    const chat = async (externalId: string) =>
      agent({
        kind: 'chat',
        id: await chats.chatOf({ ownerId: sam.ownerId, network: 'harbour', externalId, name: externalId }),
      })
    const maker = await chat('Plan the trip')
    const other = await chat('Book the trains')

    const { id } = await artefacts.create(maker, {
      kind: 'markdown',
      title: 'Trip',
      collectionId: null,
      designSystemId: null,
      content: Buffer.from('One'),
    })
    await artefacts.save(maker, id, Buffer.from('Two'), { base: 1, note: null })

    expect(await artefacts.list(maker)).toMatchObject([{ id, latestVersion: 2 }])
    expect(await artefacts.list(other)).toEqual([])
    await expect(artefacts.content(other, id, 'latest')).rejects.toThrow('This chat cannot open')

    await test.app.get(AccessService).request(other, { kind: 'artefact', id }, 'edit', 'To add the trains.')
    const [request] = (await sam.get('/api/access-requests').expect(200)).body
    expect(request).toMatchObject({ reader: { kind: 'chat' }, readerName: 'Book the trains' })
    await sam
      .post(`/api/access-requests/${request.id}/decision`, { decision: 'allow', level: 'edit' })
      .expect(204)

    await expect(
      artefacts.save(other, id, Buffer.from('Three'), { base: 2, note: null }),
    ).resolves.toMatchObject({ outcome: 'saved' })
    expect((await sam.get(`/api/access/artefact/${id}`).expect(200)).body.readers).toMatchObject([
      { name: 'Book the trains', level: 'edit' },
      { name: 'Plan the trip', level: 'edit' },
    ])
  })

  it('that may suggest change nothing until a person accepts', async () => {
    const captain = await agent()
    const id = await create('markdown', 'One')
    await setLevel(id, 'suggest')

    const { outcome } = await artefacts.save(captain, id, Buffer.from('Two'), { base: 1, note: 'Shorter' })
    const waiting = await sam.get(`/api/suggestions/artefact/${id}`).expect(200)
    const [suggestion] = waiting.body

    expect(outcome).toBe('suggested')
    expect(suggestion).toMatchObject({ reason: 'Shorter', authorName: 'Release captain', baseVersion: 1 })
    expect((await sam.get(`/api/suggestions/${suggestion.id}/proposed/content`).expect(200)).text).toBe('Two')
    expect((await sam.get(`/api/artefacts/${id}`).expect(200)).body.latestVersion).toBe(1)

    await sam.post(`/api/suggestions/${suggestion.id}/decision`, { decision: 'accept' }).expect(204)

    expect(await readText(id, 2)).toBe('Two')
    await sam.post(`/api/suggestions/${suggestion.id}/decision`, { decision: 'decline' }).expect(409)
  })

  it('that suggest an artboard have it shown as it would look', async () => {
    const captain = await agent()
    const id = await create('design', JSON.stringify(design(artboard('a1', '<h1>Now</h1>'))))
    await setLevel(id, 'suggest')
    const proposed = Buffer.from(JSON.stringify(design(artboard('a1', '<h1>Next</h1>'))))
    await artefacts.save(captain, id, proposed, { base: 1, note: null })
    const [suggestion] = (await sam.get(`/api/suggestions/artefact/${id}`).expect(200)).body
    const path = `/api/suggestions/${suggestion.id}/proposed/artboards/a1`

    expect((await sam.get(path).expect(200)).text).toContain('Next')
    await (await test.person('alex')).get(path).expect(404)
  })

  it('have a suggestion kept open when it no longer fits', async () => {
    const captain = await agent()
    const id = await create('markdown', 'One')
    await setLevel(id, 'suggest')
    await artefacts.save(captain, id, Buffer.from('Two'), { base: 1, note: null })
    await save(id, 'Mine', 1).expect(201)
    const [suggestion] = (await sam.get(`/api/suggestions/artefact/${id}`).expect(200)).body

    await sam.post(`/api/suggestions/${suggestion.id}/decision`, { decision: 'accept' }).expect(409)

    expect((await sam.get(`/api/suggestions/artefact/${id}`).expect(200)).body).toHaveLength(1)
    expect(await readText(id, 2)).toBe('Mine')
  })
})

describe('collections', () => {
  it('give an artefact made in them their access, and leave it that access when it is moved out', async () => {
    const collection = await test.db
      .insertInto('collections')
      .values({ ownerId: sam.ownerId, name: 'harbour' })
      .returning('id')
      .executeTakeFirstOrThrow()
    await sam.put(`/api/access/collection/${collection.id}/group/${work}`, { level: 'view' }).expect(200)

    const made = await sam
      .post('/api/artefacts', { kind: 'markdown', title: 'Notes', collectionId: collection.id })
      .expect(201)
    const moved = await sam.patch(`/api/artefacts/${made.body.id}`, { collectionId: null }).expect(200)

    expect(made.body).toMatchObject({ followsCollection: true, groupIds: [work] })
    expect(moved.body).toMatchObject({ followsCollection: false, groupIds: [work], collectionId: null })
  })
})

describe('the data store', () => {
  it('replaces the value of a key', async () => {
    const id = await create('page', '<p>Votes')

    await sam.put(`/api/artefacts/${id}/data/votes`, { value: { yes: 1 } }).expect(200)
    await sam.put(`/api/artefacts/${id}/data/votes`, { value: [1, null] }).expect(200)

    expect((await sam.get(`/api/artefacts/${id}/data`).expect(200)).body).toMatchObject([
      { key: 'votes', value: [1, null] },
    ])
  })

  it('refuses more than it can hold', async () => {
    const id = await create('page', '<p>Votes')
    const half = 'x'.repeat(900_000)

    await sam.put(`/api/artefacts/${id}/data/big`, { value: 'x'.repeat(1_100_000) }).expect(413)
    for (let index = 0; index < 9; index += 1) {
      await sam.put(`/api/artefacts/${id}/data/k${index}`, { value: half }).expect(200)
    }

    const refused = await sam.put(`/api/artefacts/${id}/data/k9`, { value: half }).expect(413)
    expect(refused.body.code).toBe('data_store_full')
  })

  it('refuses NUL characters', async () => {
    const id = await create('page', '<p>Votes')

    await sam.put(`/api/artefacts/${id}/data/a`, { value: 'a\0b' }).expect(400)
    await sam.put(`/api/artefacts/${id}/data/a`, { value: 'a\\u0000b' }).expect(200)
  })
})

it('deletes an artefact with everything on it', async () => {
  const id = await create('markdown', 'One')

  await sam.delete(`/api/artefacts/${id}`).expect(204)

  await sam.get(`/api/artefacts/${id}`).expect(404)
  await sam.get(`/api/comments/artefact/${id}`).expect(404)
})
