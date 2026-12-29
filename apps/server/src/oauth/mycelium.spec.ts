import { createHash } from 'node:crypto'

import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { ConnectionsService } from '../connections/connections.service.js'
import type { InstructionsForApp } from '../instructions/instructions.service.js'
import { PagesService } from '../pages/pages.service.js'
import { NETWORK, PUBLIC_KEY, signCall } from '../testing/signing.js'
import { createTestApp, type TestApp, type TestPerson } from '../testing/test-app.js'

const MYCELIUM = 'https://mycelium.example.com'
const VERIFIER = 'an-invented-verifier-of-at-least-43-characters-0'
const REQUEST = {
  response_type: 'code',
  client_id: 'mycelium',
  redirect_uri: `${MYCELIUM}/api/v1/artefacts/callback`,
  code_challenge: createHash('sha256').update(VERIFIER).digest('base64url'),
  code_challenge_method: 'S256',
  state: 'a-state',
  network: NETWORK,
  public_key: PUBLIC_KEY.x,
}

type Tokens = { access_token: string; network_token: string }

let test: TestApp
let sam: TestPerson
let people = 0

beforeAll(async () => {
  test = await createTestApp({ MYCELIUM_URL: MYCELIUM })
})
beforeEach(async () => {
  sam = await test.person(`sam-${(people += 1)}`)
})
afterAll(() => test.close())

async function signIn(): Promise<Tokens> {
  const { body } = await sam.post('/api/oauth/authorization', { request: REQUEST, allow: true }).expect(200)
  const { client_id, redirect_uri } = REQUEST
  const code = new URL(body.address).searchParams.get('code')
  const answer = await request(test.server)
    .post('/oauth/token')
    .type('form')
    .send({ grant_type: 'authorization_code', code, client_id, redirect_uri, code_verifier: VERIFIER })
    .expect(200)

  return answer.body
}

const send = (token: string, body: object) =>
  request(test.server).put('/api/connected-app/groups').set('Authorization', `Bearer ${token}`).send(body)
const readAs = (token: string) =>
  request(test.server).get('/api/groups').set('Authorization', `Bearer ${token}`)
const connected = async () => (await sam.get('/api/connections').expect(200)).body
const groupNames = async () =>
  (await sam.get('/api/groups').expect(200)).body.map((group: { name: string }) => group.name)

describe('signing in from Mycelium', () => {
  it('names the address it returns to, and accepts no other', async () => {
    const details = await sam.get(`/api/oauth/authorization?${new URLSearchParams(REQUEST)}`).expect(200)
    expect(details.body).toMatchObject({
      appName: 'Mycelium',
      returnsTo: 'mycelium.example.com',
      actsAs: 'person',
    })

    const elsewhere = { ...REQUEST, redirect_uri: 'https://other.example.org/api/v1/artefacts/callback' }
    await sam.post('/api/oauth/authorization', { request: elsewhere, allow: true }).expect(400)
    const { network: _, ...unnamed } = REQUEST
    await sam.post('/api/oauth/authorization', { request: unnamed, allow: true }).expect(400)
  })

  it('gives one token for the person and one for the agents, as one connected app', async () => {
    const tokens = await signIn()

    await readAs(tokens.access_token).expect(200)
    await readAs(tokens.network_token).expect(403)
    const call = { tool: 'read', args: {} }
    const signature = await signCall({ ...call, now: test.clock.now(), group: null })
    const agent = await test.app.get(ConnectionsService).agentOf(tokens.network_token, { ...call, signature })
    expect(agent).toMatchObject({ kind: 'agent', reader: { kind: 'chat' } })

    const [app, ...others] = await connected()
    expect(app).toMatchObject({ name: 'Mycelium', access: 'all_groups', network: NETWORK })
    expect(others).toEqual([])

    await sam.delete(`/api/connections/${app.id}`).expect(204)
    await readAs(tokens.access_token).expect(401)
    await send(tokens.network_token, { groups: [] }).expect(401)
  })

  it('replaces both tokens when it signs in again, and keeps the groups', async () => {
    const before = await signIn()
    await send(before.network_token, { groups: [{ id: 'g-work', name: 'Work' }] }).expect(200)
    const matched = (await connected())[0].groups

    const after = await signIn()

    await readAs(before.access_token).expect(401)
    await send(before.network_token, { groups: [] }).expect(401)
    await readAs(after.access_token).expect(200)
    expect(await connected()).toMatchObject([{ groups: matched }])
  })
})

describe('the groups Mycelium sends', () => {
  it('are matched when they first appear: by name, or to a new group', async () => {
    const { body: work } = await sam.post('/api/groups', { name: 'work' }).expect(201)
    const { network_token: token } = await signIn()
    const groups = [
      { id: 'g-home', name: 'Home' },
      { id: 'g-work', name: 'Work' },
    ]

    await send(token, { groups }).expect(200)

    expect(await groupNames()).toEqual(['work', 'Home'])
    const [app] = await connected()
    expect(app.groups).toMatchObject([
      { externalId: 'g-home', groupId: expect.any(String) },
      { externalId: 'g-work', groupId: work.id },
    ])

    await sam.put(`/api/connections/${app.id}/groups/g-work`, { groupId: null }).expect(200)
    await send(token, { groups }).expect(200)
    expect((await connected())[0].groups[1]).toMatchObject({ externalId: 'g-work', groupId: null })
  })
})

describe('a public page that Mycelium passes on', () => {
  const forwarded = (token: string, host: string, path = '/') =>
    request(test.server)
      .get(path)
      .set('Host', 'artefacts.test')
      .set('X-Artefacts-Host', host)
      .set('X-Artefacts-Connection', token)

  async function shared(isPublic: boolean): Promise<URL> {
    const note = { kind: 'markdown', title: 'Tide table', content: '# Tides' }
    const { body } = await sam.post('/api/artefacts', note).expect(201)
    const saved = await sam.put(`/api/addresses/artefact/${body.id}`, { isPublic }).expect(200)

    return new URL(saved.body.url)
  }

  it('opens as if it came to its own address', async () => {
    const { network_token: token, access_token: person } = await signIn()
    const { host } = await shared(true)

    const site = await forwarded(token, host, '/_site').expect(200)
    expect(site.body).toMatchObject({ title: 'Tide table' })
    await forwarded(token, 'nothing-here.pages.test').expect(404)

    for (const wrong of ['mya_wrong', '', person]) {
      await forwarded(wrong, host, '/_site').expect(403)
    }

    await forwarded(token, 'other.example.org', '/_site').expect(403)
  })

  it('signs its owner in, and saves only from the page itself', async () => {
    const { network_token: token } = await signIn()
    const page = { kind: 'page', title: 'Counter', content: '<p>Hi' }
    const { body } = await sam.post('/api/artefacts', page).expect(201)
    const saved = await sam.put(`/api/addresses/artefact/${body.id}`, { isPublic: false }).expect(200)
    const { host } = new URL(saved.body.url)

    const refused = await forwarded(token, host).expect(302)
    const enter = new URL(String(refused.headers['location']))
    const back = await sam.get(enter.pathname + enter.search).expect(302)
    const address = new URL(String(back.headers['location']))
    expect(address.host).toBe(host)
    const entered = await forwarded(token, host, address.pathname + address.search).expect(302)
    const cookie = String(entered.headers['set-cookie']).split(';')[0] ?? ''

    const save = (origin: string) =>
      request(test.server)
        .put(`/_site/artefacts/${body.id}/data/count`)
        .set('Host', 'artefacts.test')
        .set('X-Artefacts-Host', host)
        .set('X-Artefacts-Connection', token)
        .set('Cookie', cookie)
        .set('Origin', origin)
        .send({ value: 1 })
    await save(`http://${host}`).expect(200)
    await save('http://artefacts.test').expect(403)
  })
})

it('tells Mycelium what a person decided about a suggestion', async () => {
  const { network_token: token } = await signIn()
  const { body: work } = await sam.post('/api/groups', { name: 'Work' }).expect(201)
  await send(token, { groups: [{ id: 'g-work', name: 'Work' }] }).expect(200)
  const socket = await test.openSocket('/api/live/instructions', { authorization: `Bearer ${token}` })
  const sent: InstructionsForApp[] = []
  socket.on('message', (data) => sent.push(JSON.parse(String(data))))
  await vi.waitFor(() => expect(sent.at(-1)).toMatchObject({ decisions: [] }))
  const pageId = sent.at(-1)!.instructions[0]!.id
  await sam.put(`/api/access/page/${pageId}/group/${work.id}`, { level: 'suggest' })
  const suggest = async (chat: string) => {
    const call = { tool: 'knowledge_write', args: {} }
    const signature = await signCall({ ...call, now: test.clock.now(), chat })
    const agent = await test.app.get(ConnectionsService).agentOf(token, { ...call, signature })
    const change = { base: 1, body: `Be brief in ${chat}.`, reason: 'You asked for it.' }

    return (await test.app.get(PagesService).write(agent, pageId, change)).suggestionId
  }
  const declined = await suggest('chat-1')
  const accepted = await suggest('chat-2')

  await sam.post(`/api/suggestions/${declined}/decision`, { decision: 'decline' }).expect(204)
  test.clock.advance(1)
  await sam.post(`/api/suggestions/${accepted}/decision`, { decision: 'accept' }).expect(204)

  await vi.waitFor(() =>
    expect(sent.at(-1)?.decisions).toMatchObject([
      { suggestionId: declined, chat: 'chat-1', outcome: 'declined', reason: null },
      { suggestionId: accepted, chat: 'chat-2', outcome: 'accepted', reason: null },
    ]),
  )
  socket.close()
})

it('takes a change to instructions as a suggestion from a chat nobody gave access', async () => {
  const { network_token: token } = await signIn()
  await send(token, { groups: [{ id: 'g-new', name: 'New' }] }).expect(200)
  const socket = await test.openSocket('/api/live/instructions', { authorization: `Bearer ${token}` })
  await new Promise((resolve) => socket.once('message', resolve))
  socket.close()
  const listed = async (path: string) =>
    (await sam.get(path).expect(200)).body as { id: string; title: string; name: string }[]
  const pageId = (await listed('/api/pages')).find((page) => page.title === 'All groups')!.id
  const groupId = (await listed('/api/groups')).find((group) => group.name === 'New')!.id
  const write = async (group: string | null, id = pageId) => {
    const call = { tool: 'knowledge_write', args: {} }
    const signature = await signCall({ ...call, now: test.clock.now(), group })
    const agent = await test.app.get(ConnectionsService).agentOf(token, { ...call, signature })

    return test.app.get(PagesService).write(agent, id, { base: 1, body: 'Be brief.', reason: '' })
  }

  expect(await write(null)).toMatchObject({ page: { version: 1 }, suggestionId: expect.any(String) })
  expect(await write('g-new')).toMatchObject({ page: { version: 1 }, suggestionId: expect.any(String) })

  for (const level of ['none', 'view']) {
    await sam.put(`/api/access/page/${pageId}/group/${groupId}`, { level }).expect(200)
    await expect(write('g-new')).rejects.toMatchObject({ status: 403 })
  }

  await sam.put(`/api/access/page/${pageId}/group/${groupId}`, { level: 'edit' }).expect(200)
  expect(await write('g-new')).toMatchObject({ page: { version: 2 }, suggestionId: null })

  const { body: collection } = await sam.post('/api/collections', { name: 'Notes' }).expect(201)
  const { body: note } = await sam.post('/api/pages', { collectionId: collection.id }).expect(201)
  await expect(write(null, note.id)).rejects.toMatchObject({ status: 403 })
})

it('sends the instructions of assistants to Mycelium, with a page for each new one', async () => {
  const { network_token: token } = await signIn()
  const assistants = [{ id: 'a-tides', name: 'Tides' }]
  const groups = [{ id: 'g-work', name: 'Work' }]
  await send(token, { groups, assistants }).expect(200)
  const long = 'Tides. '.repeat(120_000).trim()
  const boats = [
    { id: 'a-boats', name: 'Boats', text: 'Count the boats.' },
    ...['b', 'c', 'd'].map((id) => ({ id, name: id, text: long })),
  ]
  await send(token, { groups, assistants: [{ ...assistants[0], text: 'Too late.' }, ...boats] }).expect(200)

  const socket = await test.openSocket('/api/live/instructions', { authorization: `Bearer ${token}` })
  const sent: InstructionsForApp[] = []
  socket.on('message', (data) => sent.push(JSON.parse(String(data))))
  await vi.waitFor(() => expect(sent.at(-1)?.instructions).toHaveLength(7))
  socket.close()

  const pages = (await sam.get('/api/pages').expect(200)).body as { id: string; title: string }[]
  const idOf = (title: string) => pages.find((page) => page.title === title)?.id
  expect(sent.at(-1)?.instructions).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: idOf('All groups'), groups: null }),
      expect.objectContaining({ id: idOf('Work'), groups: ['g-work'] }),
      expect.objectContaining({ id: idOf('Tides'), groups: [], assistant: 'a-tides', text: '' }),
      expect.objectContaining({ assistant: 'a-boats', text: 'Count the boats.' }),
      expect.objectContaining({ assistant: 'd', text: long }),
    ]),
  )
})
