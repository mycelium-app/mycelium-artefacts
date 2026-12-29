import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'

import { createTestApp, type TestApp, type TestPerson } from '../testing/test-app.js'
import { CommentsService } from './comments.service.js'

let test: TestApp
let sam: TestPerson
let id: string
let people = 0

beforeAll(async () => {
  test = await createTestApp()
})
beforeEach(async () => {
  sam = await test.person(`sam-${(people += 1)}`)
  id = (await sam.post('/api/artefacts', { kind: 'design', title: 'Webhook retry' }).expect(201)).body.id
})
afterAll(() => test.close())

const comment = (body: object) => {
  test.clock.advance(1)

  return sam.post(`/api/comments/artefact/${id}`, body)
}

it('keeps replies under the comment they answer', async () => {
  const first = await comment({
    body: 'Say when it retries.',
    anchor: { artboard: 'a1', x: 10, y: 20 },
  }).expect(201)
  const reply = await comment({ body: 'Added.', parentId: first.body.id }).expect(201)
  await comment({ body: 'Thanks.', parentId: reply.body.id }).expect(201)

  const listed = await sam.get(`/api/comments/artefact/${id}`).expect(200)

  expect(listed.body).toMatchObject([
    { body: 'Say when it retries.', parentId: null, anchor: { artboard: 'a1', x: 10, y: 20 } },
    { body: 'Added.', parentId: first.body.id },
    { body: 'Thanks.', parentId: first.body.id },
  ])
})

it('resolves and reopens a comment', async () => {
  const { body } = await comment({ body: 'Say when it retries.' }).expect(201)
  const path = `/api/comments/artefact/${id}/${body.id}`

  expect((await sam.patch(path, { resolved: true }).expect(200)).body.resolved).toBe(true)
  expect((await sam.patch(path, { resolved: false }).expect(200)).body.resolved).toBe(false)
})

it('asks for text, and refuses a reply to a comment from elsewhere', async () => {
  const empty = await comment({ body: '  ' }).expect(400)

  expect(empty.body.errors).toEqual([{ field: 'body', message: 'Write a comment.' }])
  await comment({ body: 'Hello', parentId: crypto.randomUUID() }).expect(404)
})

it('lets an agent read with view access, and answer only when it may suggest', async () => {
  const groupId = (await sam.post('/api/groups', { name: 'Work' }).expect(201)).body.id
  const agent = {
    kind: 'agent',
    ownerId: sam.ownerId,
    name: 'Release captain',
    connectionId: crypto.randomUUID(),
    reader: { kind: 'group', id: groupId },
    chatId: null,
  } as const
  const comments = test.app.get(CommentsService)
  const target = { kind: 'artefact', id } as const
  const reply = { body: 'Added.', parentId: null, anchor: null }
  const allow = (level: string) =>
    sam.put(`/api/access/artefact/${id}/group/${groupId}`, { level }).expect(200)

  await allow('view')
  await expect(comments.list(agent, target)).resolves.toEqual([])
  await expect(comments.create(agent, target, reply)).rejects.toThrow('request_access')

  await allow('suggest')
  await expect(comments.create(agent, target, reply)).resolves.toMatchObject({
    authorName: 'Release captain',
  })
})
