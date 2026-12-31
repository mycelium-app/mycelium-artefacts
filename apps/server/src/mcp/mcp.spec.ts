import { once } from 'node:events'
import type { AddressInfo } from 'node:net'

import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import request from 'supertest'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { FilesRepository } from '../artefacts/files.repository.js'
import { CALL_META_KEY } from '../constants.js'
import { NETWORK, PUBLIC_KEY, signCall } from '../testing/signing.js'
import { createTestApp, type TestApp, type TestPerson } from '../testing/test-app.js'

let test: TestApp
let sam: TestPerson
let work: string
let client: Client
let people = 0

beforeAll(async () => {
  test = await createTestApp()
  test.server.listen(0)
  await once(test.server, 'listening')
})
beforeEach(async () => {
  sam = await test.person(`sam-${(people += 1)}`)
  work = (await sam.post('/api/groups', { name: 'Work' }).expect(201)).body.id
  client = await connect(
    (await sam.post('/api/connections', { access: 'group', name: 'Web', groupId: work }).expect(201)).body
      .token,
  )
})
afterEach(() => client.close())
afterAll(() => test.close())

async function connect(token: string): Promise<Client> {
  const { port } = test.server.address() as AddressInfo
  const connected = new Client({ name: 'test', version: '1.0.0' })
  await connected.connect(
    new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }),
  )

  return connected
}

async function call(name: string, args: Record<string, unknown> = {}, meta: Record<string, unknown> = {}) {
  const answer = await client.callTool({ name, arguments: args, _meta: meta })
  const texts = answer.content.map((part) => (part.type === 'text' ? part.text : ''))

  return { texts, text: texts.join('\n'), isError: answer.isError === true }
}

const idIn = (text: string) => /(?:artefact|page) ([0-9a-f-]{36})/.exec(text)?.[1] ?? ''

it('describes every tool with its arguments', async () => {
  const { tools } = await client.listTools()

  expect(tools.map((tool) => tool.name)).toEqual([
    'create_artifact',
    'find_artifacts',
    'read_artifact',
    'read_artifact_feedback',
    'update_artifact',
    'design_set_artboard',
    'design_remove_item',
    'knowledge_search',
    'knowledge_read',
    'knowledge_write',
    'add_comment',
    'request_access',
  ])
  expect(tools[0]?.inputSchema).toMatchObject({ type: 'object', required: ['kind', 'title'] })
})

it.each([
  ['initialize', '2025-06-18', {}],
  [
    'server/discover',
    '2026-07-28',
    {
      'io.modelcontextprotocol/protocolVersion': '2026-07-28',
      'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1.0.0' },
      'io.modelcontextprotocol/clientCapabilities': {},
    },
  ],
])(
  'declares where an app sends its groups and follows the instructions, in %s',
  async (method, version, _meta) => {
    const web = { access: 'group', name: 'Phone', groupId: work }
    const { token } = (await sam.post('/api/connections', web).expect(201)).body
    const clientInfo = { name: 'test', version: '1.0.0' }

    const answer = await request(test.server)
      .post('/mcp')
      .set('Accept', 'application/json, text/event-stream')
      .set('Authorization', `Bearer ${token}`)
      .set('MCP-Protocol-Version', version)
      .set('Mcp-Method', method)
      .send({
        jsonrpc: '2.0',
        id: 1,
        method,
        params: { protocolVersion: version, capabilities: {}, clientInfo, _meta },
      })

    const { result } = JSON.parse(answer.text.slice(answer.text.indexOf('{')))
    expect(result.capabilities).toMatchObject({
      tools: {},
      extensions: {
        'mycelium/instructions': {
          addresses: { groups: '/api/connected-app/groups', live: '/api/live/instructions' },
        },
        'mycelium/person': {
          addresses: { api: '/api', live: '/api/live', match_groups: '/settings' },
        },
      },
    })
  },
)

describe('artefacts', () => {
  it('are made, found, read and changed', async () => {
    const made = await call('create_artifact', { kind: 'markdown', title: 'Release notes', content: '# One' })
    const id = idIn(made.text)

    expect(await call('update_artifact', { artifact: id, content: '# Two', base_version: 1 })).toMatchObject({
      text: 'Saved "Release notes" as version 2.',
    })
    expect((await call('read_artifact', { artifact: id })).texts[0]).toBe('# Two')
    expect((await call('find_artifacts', { query: 'release' })).text).toContain(
      `ID ${id}, version 2, access edit`,
    )

    const stale = await call('update_artifact', { artifact: id, content: '# Three', base_version: 1 })

    expect(stale).toMatchObject({ isError: true })
    expect(stale.text).toContain('changed after version 1')
  })

  it('take binary files', async () => {
    const made = await call('create_artifact', {
      kind: 'file',
      title: 'Report',
      media_type: 'application/pdf',
      content_base64: Buffer.from([0x25, 0x50, 0, 0xff]).toString('base64'),
    })
    const id = idIn(made.text)

    const file = await sam.get(`/api/artefacts/${id}/versions/1/content`).buffer(true).expect(200)

    expect(file.body).toEqual(Buffer.from([0x25, 0x50, 0, 0xff]))
    expect((await call('read_artifact', { artifact: id })).text).toContain('application/pdf, 4 bytes')
  })

  it('that are designs are read and changed by artboard', async () => {
    const id = idIn((await call('create_artifact', { kind: 'design', title: 'Screens' })).text)

    const added = await call('design_set_artboard', { artifact: id, name: 'Login', html: '<p>Hello</p>' })
    const summary = await call('read_artifact', { artifact: id })

    expect(added.text).toContain('Artboard a1.')
    expect(summary.text).toContain('- artboard "Login" (a1): x 0, y 0, w 1440, h 900')
    expect((await call('read_artifact', { artifact: id, artboard: 'login' })).texts[0]).toContain(
      '<p>Hello</p>',
    )
  })

  it('that are designs are listed without opening their artboards', async () => {
    const id = idIn((await call('create_artifact', { kind: 'design', title: 'Screens' })).text)
    await call('design_set_artboard', { artifact: id, name: 'Login', html: '<p>Hello</p>' })
    await call('design_set_artboard', { artifact: id, name: 'Home', html: '<p>Home</p>' })
    const read = vi.spyOn(test.app.get(FilesRepository), 'read')

    const summary = await call('read_artifact', { artifact: id })

    expect(summary.text).toContain('- artboard "Home" (a2)')
    expect(read).toHaveBeenCalledTimes(1)
    read.mockRestore()
  })

  it('give back what people left on them', async () => {
    const id = idIn((await call('create_artifact', { kind: 'page', title: 'Vote', content: '<p>Vote' })).text)
    const comment = await sam.post(`/api/comments/artefact/${id}`, { body: 'Larger <b>text</b>' }).expect(201)
    await sam.put(`/api/artefacts/${id}/data/choice`, { value: 'blue' }).expect(200)

    const feedback = await call('read_artifact_feedback', { artifact: id })

    expect(feedback.text).toContain('Larger &lt;b>text&lt;/b>')
    expect(feedback.text).toContain('- choice = "blue"')

    await call('add_comment', {
      kind: 'artefact',
      id,
      body: 'Done.',
      reply_to: comment.body.id,
      resolve: true,
    })

    expect((await call('read_artifact_feedback', { artifact: id })).text).toContain('No unresolved comments.')
  })
})

describe('knowledge pages', () => {
  let harbour: string

  beforeEach(async () => {
    harbour = (await sam.post('/api/collections', { name: 'harbour' }).expect(201)).body.id
    await sam.put(`/api/access/collection/${harbour}/group/${work}`, { level: 'edit' }).expect(200)
  })

  it('are added, searched, read and changed', async () => {
    const added = await call('knowledge_write', {
      collection: 'Harbour',
      title: 'Releasing',
      body: 'Tag it.',
    })
    const id = idIn(added.text)

    expect((await call('knowledge_search', { query: 'tag' })).text).toContain(`<page id="${id}"`)

    await call('knowledge_write', { page: id, body: 'Tag it.\n\nPublish it.', base_version: 1 })
    const read = await call('knowledge_read', { page: id })

    expect(read.texts[0]).toBe('Tag it.\n\nPublish it.')
    expect(read.texts[1]).toContain('version 2')
  })

  it('name the open collections when the given one is not there', async () => {
    const refused = await call('knowledge_write', { collection: 'ledger', title: 'x', body: '' })

    expect(refused).toMatchObject({ isError: true })
    expect(refused.text).toContain('Collections open here: harbour.')
  })
})

it('lets a chat ask for what it cannot open', async () => {
  const { id } = (await sam.post('/api/artefacts', { kind: 'markdown', title: 'Plan' }).expect(201)).body

  expect((await call('read_artifact', { artifact: id })).text).toContain('Call request_access')

  await call('request_access', { kind: 'artefact', id, access: 'view', reason: 'To check the dates.' })

  expect((await sam.get('/api/access-requests').expect(200)).body).toMatchObject([
    { level: 'view', reason: 'To check the dates.', reader: { kind: 'group', id: work } },
  ])
})

it('says which argument is wrong', async () => {
  const refused = await call('create_artifact', { kind: 'poster', title: 'x' })

  expect(refused).toMatchObject({ isError: true })
  expect(refused.text).toContain('kind: ')
})

it('takes signed calls from an app for all groups, and refuses unsigned ones', async () => {
  const { token } = (
    await sam
      .post('/api/connections', {
        access: 'all_groups',
        name: 'Runtime',
        network: NETWORK,
        publicKey: PUBLIC_KEY,
      })
      .expect(201)
  ).body
  await client.close()
  client = await connect(token)
  const args = { kind: 'markdown', title: 'Trip' }
  const signature = await signCall({ tool: 'create_artifact', args, now: test.clock.now(), group: null })

  expect((await call('create_artifact', args)).text).toContain('did not sign this call')
  expect(
    (await call('create_artifact', { ...args, title: 'Other' }, { [CALL_META_KEY]: signature })).text,
  ).toContain('did not sign this call')

  const made = await call('create_artifact', args, { [CALL_META_KEY]: signature })

  expect(made.text).toContain('Created markdown "Trip"')
})
