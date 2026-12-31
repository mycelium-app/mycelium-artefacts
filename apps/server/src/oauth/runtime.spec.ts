import { createHash } from 'node:crypto'
import { once } from 'node:events'

import request from 'supertest'
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'

import { NETWORK, PUBLIC_KEY } from '../testing/signing.js'
import { createTestApp, type TestApp, type TestPerson } from '../testing/test-app.js'

const VERIFIER = 'an-invented-verifier-of-at-least-43-characters-0'
const REQUEST = {
  response_type: 'code',
  client_id: 'runtime',
  redirect_uri: 'http://127.0.0.1:4790/callback',
  code_challenge: createHash('sha256').update(VERIFIER).digest('base64url'),
  code_challenge_method: 'S256',
  state: 'a-state',
  network: NETWORK,
  public_key: PUBLIC_KEY.x,
}
const BY_HAND = { access: 'all_groups', name: 'By hand', network: NETWORK, publicKey: PUBLIC_KEY }

type Tokens = { access_token: string; network_token: string }

let test: TestApp
let sam: TestPerson
let ada: TestPerson
let people = 0

beforeAll(async () => {
  test = await createTestApp()
})
beforeEach(async () => {
  people += 1
  sam = await test.person(`sam-${people}`)
  ada = await test.person(`ada-${people}`)
})
afterAll(() => test.close())

async function signIn(person: TestPerson): Promise<Tokens> {
  const { body } = await person
    .post('/api/oauth/authorization', { request: REQUEST, allow: true })
    .expect(200)
  const { client_id, redirect_uri } = REQUEST
  const code = new URL(body.address).searchParams.get('code')
  const answer = await request(test.server)
    .post('/oauth/token')
    .type('form')
    .send({ grant_type: 'authorization_code', code, client_id, redirect_uri, code_verifier: VERIFIER })
    .expect(200)

  return answer.body
}

const bearer = (token: string) => ({ authorization: `Bearer ${token}` })
const readAs = (token: string) => request(test.server).get('/api/groups').set(bearer(token))
const sendGroups = (token: string) =>
  request(test.server)
    .put('/api/connected-app/groups')
    .set(bearer(token))
    .send({ groups: [{ id: 'g-work', name: 'Work' }] })
const listTools = (token: string) =>
  request(test.server)
    .post('/mcp')
    .set('Accept', 'application/json, text/event-stream')
    .set(bearer(token))
    .send({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
const revoke = (token: string) => request(test.server).post('/oauth/revoke').type('form').send({ token })
const connected = async (person: TestPerson) => (await person.get('/api/connections').expect(200)).body

async function matchWork(person: TestPerson, token: string): Promise<string> {
  const { body: work } = await person.post('/api/groups', { name: 'Work' }).expect(201)
  const { body: connection } = await sendGroups(token).expect(200)
  await person.put(`/api/connections/${connection.id}/groups/g-work`, { groupId: work.id }).expect(200)

  return work.id
}

it('asks once for the person and the agents, on a server without Mycelium', async () => {
  const details = await sam.get(`/api/oauth/authorization?${new URLSearchParams(REQUEST)}`).expect(200)
  expect(details.body).toMatchObject({
    appName: 'Mycelium Runtime',
    actsAs: 'person',
    forAllGroups: true,
  })

  const { network: _, ...unnamed } = REQUEST
  await sam.post('/api/oauth/authorization', { request: unnamed, allow: true }).expect(400)
  const elsewhere = { ...REQUEST, redirect_uri: 'https://runtime.example.com/callback' }
  await sam.post('/api/oauth/authorization', { request: elsewhere, allow: true }).expect(400)
})

it('refuses each token where the other one belongs, without calling it ended', async () => {
  const tokens = await signIn(sam)

  await readAs(tokens.access_token).expect(200)
  await listTools(tokens.network_token).expect(200)
  await readAs(tokens.network_token).expect(403)
  await listTools(tokens.access_token).expect(403)
  await sendGroups(tokens.access_token).expect(403)

  for (const [path, token] of [
    ['/api/live', tokens.network_token],
    ['/api/live/instructions', tokens.access_token],
  ] as const) {
    const [refused] = await once(await test.openSocket(path, bearer(token)), 'error')
    expect(String(refused)).toContain('403')
  }
})

it('leaves the groups of Runtime for a person to match', async () => {
  await sam.post('/api/groups', { name: 'Work' }).expect(201)
  const { body } = await sendGroups((await signIn(sam)).network_token).expect(200)

  expect(body.groups).toEqual([{ externalId: 'g-work', externalName: 'Work', groupId: null }])
})

it('takes over the connection made by hand that was used last, with its groups', async () => {
  const { body: unused } = await sam.post('/api/connections', { ...BY_HAND, name: 'Unused' }).expect(201)
  const { body: used } = await sam.post('/api/connections', BY_HAND).expect(201)
  const { body: newest } = await sam.post('/api/connections', { ...BY_HAND, name: 'Newest' }).expect(201)
  const groupId = await matchWork(sam, used.token)

  const tokens = await signIn(sam)

  await sendGroups(used.token).expect(401)
  await sendGroups(tokens.network_token).expect(200)
  const listed = await connected(sam)
  expect(listed).toHaveLength(3)
  expect(listed.find((each: { id: string }) => each.id === used.id)).toMatchObject({
    name: 'By hand',
    groups: [{ externalId: 'g-work', groupId }],
  })
  await sendGroups(unused.token).expect(200)
  await sendGroups(newest.token).expect(200)
})

it('ends both tokens and the open sockets when either token is revoked', async () => {
  for (const which of ['access_token', 'network_token'] as const) {
    const tokens = await signIn(sam)
    const socket = await test.openSocket('/api/live', bearer(tokens.access_token))
    await once(socket, 'open')
    const closed = once(socket, 'close')

    await revoke(tokens[which]).expect(200)

    expect((await closed)[0]).toBe(4401)
    await readAs(tokens.access_token).expect(401)
    await listTools(tokens.network_token).expect(401)
    expect(await connected(sam)).toEqual([])
  }

  await revoke('mya_unknown').expect(200)
  await request(test.server).post('/oauth/revoke').type('form').send({}).expect(400)
})

it('ends nothing when the token was replaced by the same person', async () => {
  const before = await signIn(sam)
  const groupId = await matchWork(sam, before.network_token)
  const after = await signIn(sam)
  await readAs(before.access_token).expect(401)

  await revoke(before.access_token).expect(200)
  await revoke(before.network_token).expect(200)

  await readAs(after.access_token).expect(200)
  await listTools(after.network_token).expect(200)
  expect(await connected(sam)).toMatchObject([{ groups: [{ groupId }] }])
})

it('keeps the connections of two people on one network apart', async () => {
  const first = await signIn(sam)
  const groupId = await matchWork(sam, first.network_token)

  const cancelled = await signIn(ada)
  await readAs(first.access_token).expect(200)
  expect((await sendGroups(cancelled.network_token).expect(200)).body.groups).toMatchObject([
    { groupId: null },
  ])
  await revoke(cancelled.access_token).expect(200)
  expect(await connected(ada)).toEqual([])
  await readAs(first.access_token).expect(200)
  expect(await connected(sam)).toMatchObject([{ groups: [{ groupId }] }])

  const second = await signIn(ada)
  await revoke(first.access_token).expect(200)
  await listTools(first.network_token).expect(401)
  await readAs(second.access_token).expect(200)
  await listTools(second.network_token).expect(200)
})
