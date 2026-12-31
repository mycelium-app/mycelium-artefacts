import { once } from 'node:events'

import request from 'supertest'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import type { WebSocket } from 'ws'

import { NETWORK, PUBLIC_KEY } from '../testing/signing.js'
import { createTestApp, type TestApp, type TestPerson } from '../testing/test-app.js'
import type { InstructionsForApp } from './instructions.service.js'

type Sent = InstructionsForApp['instructions']

let test: TestApp
let sam: TestPerson
let work: string
let token: string
let connectionId: string

beforeAll(async () => {
  test = await createTestApp()
  sam = await test.person('Sam')
  work = (await sam.post('/api/groups', { name: 'Work' }).expect(201)).body.id
  const runtime = { access: 'all_groups', name: 'Runtime', network: NETWORK, publicKey: PUBLIC_KEY }
  const { body } = await sam.post('/api/connections', runtime).expect(201)
  token = body.token
  connectionId = body.id
})

afterAll(() => test.close())

const connect = (bearer: string) =>
  test.openSocket('/api/live/instructions', { authorization: `Bearer ${bearer}` })

async function follow(): Promise<{ socket: WebSocket; sent: Sent[] }> {
  const socket = await connect(token)
  const sent: Sent[] = []
  socket.on('message', (data) => sent.push((JSON.parse(String(data)) as InstructionsForApp).instructions))
  await vi.waitFor(() => expect(sent.length).toBeGreaterThan(0))

  return { socket, sent }
}

const pageCalled = async (title: string) =>
  (await sam.get('/api/pages').expect(200)).body.find((page: { title: string }) => page.title === title)

it('makes a page for all groups and for each group, and sends every change', async () => {
  const { socket, sent } = await follow()
  expect(sent.at(-1)).toMatchObject([{ groups: null, title: 'All groups', text: '' }])

  await test.db.updateTable('pages').set({ body: 'Be brief.' }).where('title', '=', 'All groups').execute()
  await test.db
    .updateTable('pages')
    .set({ body: 'Use the tide table.' })
    .where('title', '=', 'Work')
    .execute()
  await request(test.server)
    .put('/api/connected-app/groups')
    .set('Authorization', `Bearer ${token}`)
    .send({ groups: [{ id: 'g-work', name: 'Work' }] })
    .expect(200)
  await sam.put(`/api/connections/${connectionId}/groups/g-work`, { groupId: work }).expect(200)

  await vi.waitFor(() =>
    expect(sent.at(-1)).toMatchObject([
      { groups: null, text: 'Be brief.' },
      { groups: ['g-work'], title: 'Work', text: 'Use the tide table.' },
    ]),
  )
  socket.close()
})

it('adds a page for a new group, and lets the page of a removed group go', async () => {
  const { socket } = await follow()
  const { body: home } = await sam.post('/api/groups', { name: 'Home' }).expect(201)
  await vi.waitFor(async () => expect(await pageCalled('Home')).toMatchObject({ isInstructions: true }))

  await sam.delete(`/api/groups/${home.id}`).expect(204)

  await vi.waitFor(async () => expect(await pageCalled('Home')).toMatchObject({ isInstructions: false }))
  socket.close()
})

it('lets a person change the pages, but not move or delete them', async () => {
  const { socket } = await follow()
  const page = await pageCalled('Work')

  expect(page).toMatchObject({ isReadOnly: false })
  await sam.patch(`/api/pages/${page.id}`, { title: 'Work chats' }).expect(200)
  await sam.delete(`/api/pages/${page.id}`).expect(409)
  await sam.patch(`/api/pages/${page.id}`, { place: { collectionId: page.collectionId } }).expect(409)
  socket.close()
})

it('is only for an app that is connected for all groups, and ends when it is disconnected', async () => {
  const { body: one } = await sam
    .post('/api/connections', { access: 'group', name: 'Claude', groupId: work })
    .expect(201)

  for (const [bearer, status] of [
    [one.token, '403'],
    ['mya_wrong', '401'],
  ]) {
    const [refused] = await once(await connect(bearer), 'error')
    expect(String(refused)).toContain(status)
  }

  const { socket } = await follow()
  await sam.delete(`/api/connections/${connectionId}`).expect(204)
  const [code] = await once(socket, 'close')
  expect(code).toBe(4401)
  expect(await pageCalled('All groups')).toMatchObject({ isReadOnly: false })
})
