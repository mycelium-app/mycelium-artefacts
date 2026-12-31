import { once } from 'node:events'
import { readFile } from 'node:fs/promises'

import { sql } from 'kysely'
import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { NETWORK, PUBLIC_KEY, signCall } from '../testing/signing.js'
import { createTestApp, type TestApp, type TestPerson } from '../testing/test-app.js'
import { ConnectionsService } from './connections.service.js'
import { canonicalJson, hashArguments, verifyCall } from './signed-call.js'

let test: TestApp
let sam: TestPerson
let connections: ConnectionsService
let people = 0

beforeAll(async () => {
  test = await createTestApp()
  connections = test.app.get(ConnectionsService)
})
beforeEach(async () => {
  sam = await test.person(`sam-${(people += 1)}`)
})
afterAll(() => test.close())

async function group(name: string): Promise<string> {
  return (await sam.post('/api/groups', { name }).expect(201)).body.id
}

async function allGroups(): Promise<{ id: string; token: string }> {
  const created = await sam
    .post('/api/connections', {
      access: 'all_groups',
      name: 'Runtime',
      network: NETWORK,
      publicKey: PUBLIC_KEY,
    })
    .expect(201)

  await request(test.server)
    .put('/api/connected-app/groups')
    .set('Authorization', `Bearer ${created.body.token}`)
    .send({ groups: [{ id: 'g-work', name: 'Work' }] })
    .expect(200)

  return created.body
}

const args = { artefact: 'login-screens', zoom: 2 }

describe('a connection for one group', () => {
  it('gives every call that group, whatever the call claims', async () => {
    const work = await group('Work')
    const created = await sam
      .post('/api/connections', { access: 'group', name: 'Claude on the web', groupId: work })
      .expect(201)

    const agent = await connections.agentOf(created.body.token, { tool: 'read', args, signature: 'home' })

    expect(agent).toMatchObject({ reader: { kind: 'group', id: work }, name: 'Claude on the web' })
  })

  it('cannot use the person’s API', async () => {
    const created = await sam
      .post('/api/connections', { access: 'group', name: 'Web', groupId: await group('Work') })
      .expect(201)

    await request(test.server)
      .get('/api/groups')
      .set('Authorization', `Bearer ${created.body.token}`)
      .expect(403)
  })

  it('stops working once it is removed', async () => {
    const created = await sam
      .post('/api/connections', { access: 'group', name: 'Web', groupId: await group('Work') })
      .expect(201)

    await sam.delete(`/api/connections/${created.body.id}`).expect(204)

    await expect(
      connections.agentOf(created.body.token, { tool: 'read', args, signature: undefined }),
    ).rejects.toThrow('removed')
  })
})

describe('a connection that acts as the person', () => {
  const connect = async () => {
    const token = await connections.signIn(sam.ownerId, { groupId: null, name: 'Workspaces' })

    return { authorization: `Bearer ${token}` }
  }

  it('reads and writes what the person can', async () => {
    const headers = await connect()

    await request(test.server).post('/api/groups').set(headers).send({ name: 'Work' }).expect(201)

    const groups = await request(test.server).get('/api/groups').set(headers).expect(200)
    expect(groups.body).toMatchObject([{ name: 'Work' }])
  })

  it('follows changes over a socket, without a browser session', async () => {
    const socket = await test.openSocket('/api/live', await connect())
    const changes: unknown[] = []
    socket.on('message', (data) => changes.push(JSON.parse(String(data))))
    await once(socket, 'open')

    await group('Home')

    await vi.waitFor(() => expect(changes).toEqual([{ type: 'groups' }]))
    socket.close()
  })

  it('refuses the socket of a connection for agents', async () => {
    const groupId = await group('Work')
    const token = await connections.signIn(sam.ownerId, { groupId, name: 'Claude on the web' })

    const socket = await test.openSocket('/api/live', { authorization: `Bearer ${token}` })
    const [, response] = await once(socket, 'unexpected-response')

    expect(response.statusCode).toBe(403)
  })
})

describe('a connection for all groups', () => {
  it('shows its token once and never lists it', async () => {
    const { token } = await allGroups()

    const listed = await sam.get('/api/connections').expect(200)

    expect(listed.body).toMatchObject([{ network: NETWORK }])
    expect(JSON.stringify(listed.body)).not.toContain(token)
  })

  it('takes the group from a signed call after a person has matched it', async () => {
    const work = await group('Work')
    const { id, token } = await allGroups()
    const sign = () => signCall({ tool: 'read', args, now: test.clock.now() })

    await expect(connections.agentOf(token, { tool: 'read', args, signature: await sign() })).rejects.toThrow(
      'not matched',
    )
    await sam.put(`/api/connections/${id}/groups/g-work`, { groupId: work }).expect(200)

    const agent = await connections.agentOf(token, { tool: 'read', args, signature: await sign() })

    expect(agent).toMatchObject({
      reader: { kind: 'group', id: work },
      name: 'Release captain',
      chatId: 'chat-1',
    })
  })

  it('keeps a match when the app renames the group', async () => {
    const work = await group('Work')
    const { id, token } = await allGroups()
    await sam.put(`/api/connections/${id}/groups/g-work`, { groupId: work }).expect(200)

    const renamed = await request(test.server)
      .put('/api/connected-app/groups')
      .set('Authorization', `Bearer ${token}`)
      .send({ groups: [{ id: 'g-work', name: 'Studio' }] })
      .expect(200)

    expect(renamed.body.groups).toEqual([{ externalId: 'g-work', externalName: 'Studio', groupId: work }])
  })

  it('knows each chat in No Group by its own ID', async () => {
    const { token } = await allGroups()
    const readerIn = async (chat: string) => {
      const signature = await signCall({ tool: 'read', args, now: test.clock.now(), group: null, chat })
      const agent = await connections.agentOf(token, { tool: 'read', args, signature })

      return agent.reader
    }

    const first = await readerIn('chat-1')

    expect(first).toMatchObject({ kind: 'chat' })
    expect(await readerIn('chat-1')).toEqual(first)
    expect(await readerIn('chat-2')).not.toEqual(first)
  })

  it('answers a call while another one holds the connection and the chat', async () => {
    const { id, token } = await allGroups()
    const read = async () => {
      const signature = await signCall({ tool: 'read', args, now: test.clock.now(), group: null })

      return connections.agentOf(token, { tool: 'read', args, signature })
    }
    const first = await read()

    await test.db.transaction().execute(async (other) => {
      await other.selectFrom('connections').select('id').where('id', '=', id).forUpdate().execute()
      await other
        .selectFrom('chats')
        .select('id')
        .where('id', '=', first.reader?.id ?? '')
        .forUpdate()
        .execute()

      expect(await read()).toEqual(first)
    })
  })

  it('does not make a call wait until the disk has written its records', async () => {
    const { token } = await allGroups()
    await sql`
      create function refuse_disk_wait() returns trigger language plpgsql as $$
      begin
        if current_setting('synchronous_commit') <> 'off' then
          raise exception 'This write waits for the disk';
        end if;
        return new;
      end $$
    `.execute(test.db)
    await sql`
      create trigger refuse_disk_wait before insert on used_calls
      for each row execute function refuse_disk_wait()
    `.execute(test.db)
    await sql`
      create trigger refuse_disk_wait before update on connections
      for each row execute function refuse_disk_wait()
    `.execute(test.db)
    test.clock.advance(60)

    const signature = await signCall({ tool: 'read', args, now: test.clock.now(), group: null })
    const agent = await connections.agentOf(token, { tool: 'read', args, signature })
    await sql`drop function refuse_disk_wait cascade`.execute(test.db)

    expect(agent).toMatchObject({ chatId: 'chat-1' })
  })

  it('shows when it was last used, to the minute', async () => {
    const { token } = await allGroups()
    const lastUsed = async () => {
      await connections.authenticate(token)
      const listed = await sam.get('/api/connections').expect(200)

      return listed.body[0].lastUsedAt
    }

    const first = await lastUsed()
    test.clock.advance(59)
    expect(await lastUsed()).toBe(first)
    test.clock.advance(1)
    expect(await lastUsed()).toBe(test.clock.now().toISOString())
  })

  it('refuses the same signed call twice', async () => {
    const { token } = await allGroups()
    const signature = await signCall({
      tool: 'read',
      args,
      now: test.clock.now(),
      group: null,
    })
    await connections.agentOf(token, { tool: 'read', args, signature })

    await expect(connections.agentOf(token, { tool: 'read', args, signature })).rejects.toThrow(
      'already used',
    )
  })

  it('refuses a call already used through another connection of the same network', async () => {
    const first = await allGroups()
    const second = await allGroups()
    const call = { tool: 'read', args }
    const signature = await signCall({ ...call, now: test.clock.now(), group: null })
    await connections.agentOf(first.token, { ...call, signature })

    await expect(connections.agentOf(second.token, { ...call, signature })).rejects.toThrow('already used')
  })

  it.each([
    ['without a signature', async () => undefined],
    ['for another tool', () => signCall({ tool: 'delete', args, now: test.clock.now() })],
    ['with other arguments', () => signCall({ tool: 'read', args: { zoom: 3 }, now: test.clock.now() })],
    [
      'for another service',
      () =>
        signCall({
          tool: 'read',
          args,
          now: test.clock.now(),
          audience: 'https://other.example',
        }),
    ],
    ['from another network', () => signCall({ network: 'atlas', tool: 'read', args, now: test.clock.now() })],
    ['that names another key', () => signCall({ keyId: 'other', tool: 'read', args, now: test.clock.now() })],
    [
      'that is too old',
      () =>
        signCall({
          tool: 'read',
          args,
          now: new Date(test.clock.now().getTime() - 70_000),
        }),
    ],
    [
      'that asks to live longer than a minute',
      () => signCall({ tool: 'read', args, now: test.clock.now(), seconds: 600 }),
    ],
  ])('refuses a call %s', async (_, sign) => {
    const { token } = await allGroups()

    await expect(connections.agentOf(token, { tool: 'read', args, signature: await sign() })).rejects.toThrow(
      'did not sign',
    )
  })
})

it('does not let one person match or remove another person’s connection', async () => {
  const { id } = await allGroups()
  const alex = await test.person('alex')

  await alex.put(`/api/connections/${id}/groups/g-work`, { groupId: null }).expect(404)
  await alex.delete(`/api/connections/${id}`).expect(404)
})

describe('the published test vectors', async () => {
  const vectors = JSON.parse(
    await readFile(new URL('../../../../docs/signed-call-vectors.json', import.meta.url), 'utf8'),
  )

  it.each<{ name: string; arguments: unknown; canonical: string; hash: string }>(vectors.arguments)(
    'hash $name',
    (vector) => {
      expect(canonicalJson(vector.arguments)).toBe(vector.canonical)
      expect(hashArguments(vector.arguments)).toBe(vector.hash)
    },
  )

  it.each<{ name: string; token: string; accepted: boolean }>(vectors.calls)(
    'verify $name',
    async (vector) => {
      const call = await verifyCall(vector.token, {
        network: vectors.network,
        audience: vectors.audience,
        tool: vectors.tool,
        args: vectors.arguments[0].arguments,
        publicKey: vectors.publicKey,
        now: new Date(vectors.now),
      })

      expect(call !== undefined).toBe(vector.accepted)
    },
  )
})
