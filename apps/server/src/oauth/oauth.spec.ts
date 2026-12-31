import { createHash } from 'node:crypto'
import { once } from 'node:events'

import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { createTestApp, ORIGIN, type TestApp, type TestPerson } from '../testing/test-app.js'

const RETURN = 'https://assistant.example.com/callback'
const VERIFIER = 'an-invented-verifier-of-at-least-43-characters-0'
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url')

let test: TestApp
let sam: TestPerson
let home: string
let clientId: string
let people = 0

beforeAll(async () => {
  test = await createTestApp()
})
beforeEach(async () => {
  sam = await test.person(`sam-${(people += 1)}`)
  home = (await sam.post('/api/groups', { name: 'Home' }).expect(201)).body.id
  clientId = await register('Assistant', RETURN)
})
afterAll(() => test.close())

async function register(name: string, address: string): Promise<string> {
  const made = await request(test.server)
    .post('/oauth/register')
    .send({ client_name: name, redirect_uris: [address] })
    .expect(201)

  return made.body.client_id
}

const authorization = (more: Record<string, string> = {}) => ({
  response_type: 'code',
  client_id: clientId,
  redirect_uri: RETURN,
  code_challenge: CHALLENGE,
  code_challenge_method: 'S256',
  state: 'a-state',
  resource: `${ORIGIN}/mcp`,
  ...more,
})

async function allow(): Promise<string> {
  const { body } = await sam
    .post('/api/oauth/authorization', { request: authorization(), allow: true, groupId: home })
    .expect(200)

  return new URL(body.address).searchParams.get('code') ?? ''
}

const exchange = (code: string, more: Record<string, string> = {}) =>
  request(test.server)
    .post('/oauth/token')
    .type('form')
    .send({
      grant_type: 'authorization_code',
      code,
      client_id: clientId,
      redirect_uri: RETURN,
      code_verifier: VERIFIER,
      ...more,
    })

const initialize = (token: string) =>
  request(test.server)
    .post('/mcp')
    .set('Accept', 'application/json, text/event-stream')
    .set('Authorization', `Bearer ${token}`)
    .send({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'a', version: '1' } },
    })

it('leads an app from the MCP address to the place to sign in', async () => {
  const refused = await initialize('wrong').expect(401)
  const metadata = /resource_metadata="([^"]+)"/.exec(refused.headers['www-authenticate'] ?? '')?.[1] ?? ''
  const resource = await request(test.server).get(new URL(metadata).pathname).expect(200)
  const server = await request(test.server).get('/.well-known/oauth-authorization-server').expect(200)

  expect(resource.body).toMatchObject({
    resource: `${ORIGIN}/mcp`,
    authorization_servers: [ORIGIN],
    'mycelium/extensions': ['mycelium/instructions', 'mycelium/person'],
    'mycelium/person': {
      api: 'mycelium.artefacts',
      client_id: 'runtime',
      deletes_matches: true,
      removed_at: 'Settings, Connected apps',
    },
  })
  expect(server.body).toMatchObject({
    issuer: ORIGIN,
    authorization_endpoint: `${ORIGIN}/oauth/authorize`,
    revocation_endpoint: `${ORIGIN}/oauth/revoke`,
  })
})

it('signs an app in to the group a person allows', async () => {
  const details = await sam
    .get(`/api/oauth/authorization?${new URLSearchParams(authorization())}`)
    .expect(200)
  expect(details.body).toEqual({
    appName: 'Assistant',
    returnsTo: 'assistant.example.com',
    actsAs: 'agent',
    groupId: null,
    forAllGroups: false,
  })

  const { body } = await sam
    .post('/api/oauth/authorization', { request: authorization(), allow: true, groupId: home })
    .expect(200)
  const address = new URL(body.address)
  expect(address.origin + address.pathname).toBe(RETURN)
  expect(address.searchParams.get('state')).toBe('a-state')

  const answer = await exchange(address.searchParams.get('code') ?? '').expect(200)

  await initialize(answer.body.access_token).expect(200)
  expect((await sam.get('/api/connections').expect(200)).body).toMatchObject([
    { name: 'Assistant', access: 'group', groupId: home },
  ])
})

it('completes the connection a person already added in Settings', async () => {
  const added = await sam
    .post('/api/connections', { access: 'group', name: 'On the web', groupId: home, waitsForSignIn: true })
    .expect(201)
  expect(added.body).toMatchObject({ token: null, waitsForSignIn: true })

  const details = await sam
    .get(`/api/oauth/authorization?${new URLSearchParams(authorization())}`)
    .expect(200)
  expect(details.body.groupId).toBe(home)

  await exchange(await allow()).expect(200)

  expect((await sam.get('/api/connections').expect(200)).body).toMatchObject([
    { id: added.body.id, name: 'On the web', waitsForSignIn: false },
  ])
})

it('gives a token once, only to the app that asked, and only for ten minutes', async () => {
  const used = await allow()
  await exchange(used).expect(200)
  await exchange(used).expect(400)

  await exchange(await allow(), { code_verifier: 'another-verifier' }).expect(400)
  await exchange(await allow(), { client_id: await register('Other', RETURN) }).expect(400)

  const pasted = await allow()
  test.clock.advance(599)
  await exchange(pasted).expect(200)

  const late = await allow()
  test.clock.advance(601)
  const answer = await exchange(late).expect(400)
  expect(answer.body.error).toBe('invalid_grant')
})

it('sends the person back without a code when they cancel', async () => {
  const { body } = await sam
    .post('/api/oauth/authorization', { request: authorization(), allow: false })
    .expect(200)

  expect(new URL(body.address).searchParams.get('error')).toBe('access_denied')
  expect(new URL(body.address).searchParams.has('code')).toBe(false)
})

it('refuses to send a code to an address the app did not register', async () => {
  const changes: Record<string, string>[] = [
    { redirect_uri: 'https://elsewhere.example.com/callback' },
    { client_id: 'forged.signature' },
    { resource: 'https://elsewhere.example.com/mcp' },
  ]

  for (const more of changes) {
    await sam
      .post('/api/oauth/authorization', { request: authorization(more), allow: true, groupId: home })
      .expect(400)
  }

  await request(test.server)
    .post('/oauth/register')
    .send({ redirect_uris: ['javascript:alert(1)'] })
    .expect(400)
})

it('accepts any port for an app on the same computer', async () => {
  const local = await register('Terminal', 'http://127.0.0.1:1000/callback')

  await sam
    .post('/api/oauth/authorization', {
      request: authorization({ client_id: local, redirect_uri: 'http://127.0.0.1:2000/callback' }),
      allow: true,
      groupId: home,
    })
    .expect(200)
})

describe('Workspaces', () => {
  const LOOPBACK = 'http://127.0.0.1:49152/callback'
  const asWorkspaces = { client_id: 'workspaces', redirect_uri: LOOPBACK, device: 'atlas' }
  const { resource: _, ...signIn } = authorization(asWorkspaces)

  async function connect(): Promise<{ authorization: string }> {
    const { body } = await sam.post('/api/oauth/authorization', { request: signIn, allow: true }).expect(200)
    const code = new URL(body.address).searchParams.get('code') ?? ''
    const answer = await exchange(code, asWorkspaces).expect(200)

    return { authorization: `Bearer ${answer.body.access_token}` }
  }

  it('signs in as the person, without a group', async () => {
    const details = await sam.get(`/api/oauth/authorization?${new URLSearchParams(signIn)}`).expect(200)
    expect(details.body).toEqual({
      appName: 'Workspaces',
      returnsTo: 'Workspaces on atlas',
      actsAs: 'person',
      groupId: null,
      forAllGroups: false,
    })

    const groups = await request(test.server)
      .get('/api/groups')
      .set(await connect())
      .expect(200)

    expect(groups.body).toMatchObject([{ id: home }])
    expect((await sam.get('/api/connections').expect(200)).body).toMatchObject([
      { name: 'Workspaces', access: 'person', groupId: null },
    ])
  })

  it('makes, shares, restores and deletes pages and artefacts with its token', async () => {
    const headers = await connect()
    const call = (method: 'delete' | 'get' | 'patch' | 'post' | 'put', address: string, body?: object) =>
      request(test.server)[method](address).set(headers).send(body)

    const collection = (await call('post', '/api/collections', { name: 'harbour' }).expect(201)).body.id
    const page = (
      await call('post', '/api/pages', { collectionId: collection, body: 'High tide' }).expect(201)
    ).body.id
    const artefact = (await call('post', '/api/artefacts', { kind: 'markdown', title: 'Notes' }).expect(201))
      .body.id

    await call('patch', `/api/pages/${page}`, { title: 'Tides' }).expect(200)
    const restored = await call('post', `/api/pages/${page}/versions/1/restore`).expect(200)
    expect(restored.body.body).toContain('High tide')

    const access = await call('put', `/api/access/page/${page}/group/${home}`, { level: 'view' }).expect(200)
    expect(access.body).toMatchObject({
      followsCollection: false,
      readers: [{ name: 'Home', level: 'view' }],
    })
    const following = await call('delete', `/api/access/page/${page}`).expect(200)
    expect(following.body).toMatchObject({ followsCollection: true, readers: [] })

    const shared = await call('put', `/api/addresses/artefact/${artefact}`, { isPublic: true }).expect(200)
    expect(shared.body).toMatchObject({ name: 'notes', isPublic: true, isSaved: true })

    await call('delete', `/api/artefacts/${artefact}`).expect(204)
    await call('delete', `/api/collections/${collection}`).expect(204)
    await call('get', `/api/pages/${page}`).expect(404)
  })

  it('loses its token and its live channels at once when it is disconnected', async () => {
    const headers = await connect()
    const collection = (await sam.post('/api/collections', { name: 'harbour' }).expect(201)).body.id
    const page = (await sam.post('/api/pages', { collectionId: collection, parentId: null }).expect(201)).body
      .id
    const sockets = [
      await test.openSocket('/api/live', headers),
      await test.openSocket(`/api/live/pages/${page}`, headers),
    ]
    await Promise.all(sockets.map((socket) => once(socket, 'open')))
    const closed = Promise.all(sockets.map((socket) => once(socket, 'close')))
    const [connection] = (await sam.get('/api/connections').expect(200)).body

    await sam.delete(`/api/connections/${connection.id}`).expect(204)

    expect((await closed).map(([code]) => code)).toEqual([4401, 4401])
    await request(test.server).get('/api/groups').set(headers).expect(401)
  })

  it('is only the built-in app: another app with its name must take a group', async () => {
    const lookalike = {
      client_id: await register('Workspaces', LOOPBACK),
      redirect_uri: LOOPBACK,
      device: 'atlas',
    }
    const details = await sam
      .get(`/api/oauth/authorization?${new URLSearchParams(authorization(lookalike))}`)
      .expect(200)
    expect(details.body).toMatchObject({ actsAs: 'agent', returnsTo: '127.0.0.1:49152' })

    const answer = { request: authorization(lookalike), allow: true }
    await sam.post('/api/oauth/authorization', answer).expect(400)

    const { body } = await sam.post('/api/oauth/authorization', { ...answer, groupId: home }).expect(200)
    const code = new URL(body.address).searchParams.get('code') ?? ''
    const token = (await exchange(code, lookalike).expect(200)).body.access_token

    await request(test.server).get('/api/groups').set('Authorization', `Bearer ${token}`).expect(403)
  })

  it('returns only to the computer it runs on, and needs its own code verifier', async () => {
    for (const address of ['https://workspaces.example.com/callback', 'http://127.0.0.1:49152/elsewhere']) {
      await sam
        .post('/api/oauth/authorization', { request: { ...signIn, redirect_uri: address }, allow: true })
        .expect(400)
    }

    const { body } = await sam.post('/api/oauth/authorization', { request: signIn, allow: true }).expect(200)
    const code = new URL(body.address).searchParams.get('code') ?? ''
    await exchange(code, { ...asWorkspaces, code_verifier: 'another-verifier' }).expect(400)
  })

  it('cannot let another app in, and Settings cannot make a connection like it', async () => {
    const headers = await connect()

    await request(test.server)
      .post('/api/oauth/authorization')
      .set(headers)
      .send({ request: signIn, allow: true })
      .expect(403)
    await sam.post('/api/connections', { access: 'person', name: 'Workspaces' }).expect(400)
    await request(test.server)
      .post('/api/connections')
      .set(headers)
      .send({ access: 'group', name: 'Another', groupId: home })
      .expect(403)
  })
})
