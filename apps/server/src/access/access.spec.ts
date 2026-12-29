import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'

import type { Agent } from '../auth/actor.js'
import { createTestApp, type TestApp, type TestPerson } from '../testing/test-app.js'
import type { Level, Target } from './access.schemas.js'
import { AccessService } from './access.service.js'

let test: TestApp
let access: AccessService
let sam: TestPerson
let work: string
let home: string
let harbour: string
let releasing: string
let afterPublishing: string
let people = 0

beforeAll(async () => {
  test = await createTestApp()
  access = test.app.get(AccessService)
})
beforeEach(async () => {
  sam = await test.person(`sam-${(people += 1)}`)
  work = (await sam.post('/api/groups', { name: 'Work' }).expect(201)).body.id
  home = (await sam.post('/api/groups', { name: 'Home' }).expect(201)).body.id
  harbour = await insertCollection()
  releasing = await insertPage('Releasing', null)
  afterPublishing = await insertPage('After publishing', releasing)
})
afterAll(() => test.close())

async function insertCollection(): Promise<string> {
  const row = await test.db
    .insertInto('collections')
    .values({ ownerId: sam.ownerId, name: 'harbour' })
    .returning('id')
    .executeTakeFirstOrThrow()

  return row.id
}

async function insertPage(title: string, parentId: string | null): Promise<string> {
  const row = await test.db
    .insertInto('pages')
    .values({
      ownerId: sam.ownerId,
      collectionId: harbour,
      parentId,
      title,
      editedByKind: 'person',
      editedByName: 'Sam',
    })
    .returning('id')
    .executeTakeFirstOrThrow()

  return row.id
}

function agentIn(groupId: string | null): Agent {
  return {
    kind: 'agent',
    ownerId: sam.ownerId,
    name: 'Archivist',
    connectionId: crypto.randomUUID(),
    reader: groupId ? { kind: 'group', id: groupId } : null,
    chatId: 'c',
  }
}

const set = (kind: Target['kind'], id: string, groupId: string, level: Level) =>
  sam.put(`/api/access/${kind}/${id}/group/${groupId}`, { level }).expect(200)

const levelOf = (groupId: string | null, id: string) => access.levelOf(agentIn(groupId), { kind: 'page', id })

it('gives a group nothing until a person allows it', async () => {
  expect(await levelOf(work, releasing)).toBe('none')
  expect(await levelOf(null, releasing)).toBe('none')
})

it('makes pages follow their collection', async () => {
  await set('collection', harbour, work, 'suggest')

  expect(await levelOf(work, afterPublishing)).toBe('suggest')
  expect(await levelOf(home, afterPublishing)).toBe('none')
})

it('keeps the other groups as they were when a page gets its own access', async () => {
  await set('collection', harbour, work, 'edit')
  await set('collection', harbour, home, 'view')

  const page = await set('page', releasing, home, 'none')

  expect(page.body).toMatchObject({
    followsCollection: false,
    readers: [
      { reader: { kind: 'group', id: work }, name: 'Work', level: 'edit' },
      { reader: { kind: 'group', id: home }, name: 'Home', level: 'none' },
    ],
  })
})

it('applies a page’s own access to the pages inside it', async () => {
  await set('collection', harbour, work, 'edit')
  await set('page', releasing, work, 'view')

  expect(await levelOf(work, afterPublishing)).toBe('view')
})

it('ignores the collection once a page has its own access, until it follows it again', async () => {
  await set('page', releasing, work, 'view')
  await set('collection', harbour, work, 'edit')
  expect(await levelOf(work, releasing)).toBe('view')

  await sam.delete(`/api/access/page/${releasing}`).expect(200)

  expect(await levelOf(work, releasing)).toBe('edit')
})

it('tells an agent to ask for access, and hides pages of other people', async () => {
  const alex = await test.person('alex')

  await expect(access.require(agentIn(work), { kind: 'page', id: releasing }, 'view')).rejects.toThrow(
    'request_access',
  )
  await expect(access.require(alex, { kind: 'page', id: releasing }, 'view')).rejects.toThrow(
    'does not exist',
  )
  await alex.get(`/api/access/page/${releasing}`).expect(404)
})

it('gives access only when a person answers a request, at the level they choose', async () => {
  const agent = agentIn(work)
  await test.db
    .insertInto('connections')
    .values({
      id: agent.connectionId,
      ownerId: sam.ownerId,
      name: 'Runtime',
      actsAs: 'agent',
      groupId: work,
      tokenHash: agent.connectionId,
      publicKey: null,
      lastUsedAt: null,
    })
    .execute()
  const id = await access.request(agent, { kind: 'page', id: releasing }, 'edit', 'To add the new steps.')
  expect(await levelOf(work, releasing)).toBe('none')

  const waiting = await sam.get('/api/access-requests').expect(200)
  expect(waiting.body).toMatchObject([
    { id, level: 'edit', requestedBy: 'Archivist', target: { kind: 'page', title: 'Releasing' } },
  ])

  await sam.post(`/api/access-requests/${id}/decision`, { decision: 'allow', level: 'view' }).expect(204)

  expect(await levelOf(work, releasing)).toBe('view')
  await sam.get('/api/access-requests').expect(200, [])
  await sam.post(`/api/access-requests/${id}/decision`, { decision: 'decline' }).expect(409)
})

it('hands a removed group’s access to another group, keeping the higher level', async () => {
  await set('collection', harbour, work, 'edit')
  await set('collection', harbour, home, 'view')
  await set('page', releasing, work, 'suggest')
  await set('page', releasing, home, 'edit')

  await sam.delete(`/api/groups/${work}?moveTo=${home}`).expect(204)

  const collection = await sam.get(`/api/access/collection/${harbour}`).expect(200)
  expect(collection.body.readers).toEqual([
    { reader: { kind: 'group', id: home }, name: 'Home', level: 'edit' },
  ])
  expect(await levelOf(home, releasing)).toBe('edit')
})

it('removes a group with its access when nothing takes its place', async () => {
  await set('collection', harbour, work, 'edit')

  await sam.delete(`/api/groups/${work}`).expect(204)

  expect((await sam.get(`/api/access/collection/${harbour}`).expect(200)).body.readers).toEqual([])
})

it('does not let a person use another person’s group', async () => {
  const alex = await test.person('alex')
  const theirs = (await alex.post('/api/groups', { name: 'Theirs' }).expect(201)).body.id

  await sam.put(`/api/access/page/${releasing}/group/${theirs}`, { level: 'edit' }).expect(404)
})
