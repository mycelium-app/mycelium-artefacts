import { afterAll, beforeAll, expect, it } from 'vitest'

import { createTestApp, type TestApp } from '../testing/test-app.js'

let test: TestApp

beforeAll(async () => {
  test = await createTestApp()
})
afterAll(() => test.close())

it('stars and unstars something once, only for its owner', async () => {
  const sam = await test.person('sam')
  const alex = await test.person('alex')
  const { id } = (await sam.post('/api/collections', { name: 'harbour' }).expect(201)).body
  const isStarred = async () => (await sam.get('/api/collections').expect(200)).body[0].isStarred

  await sam.put(`/api/stars/collection/${id}`).expect(204)
  await sam.put(`/api/stars/collection/${id}`).expect(204)
  expect(await isStarred()).toBe(true)

  await sam.delete(`/api/stars/collection/${id}`).expect(204)
  expect(await isStarred()).toBe(false)
  await alex.put(`/api/stars/collection/${id}`).expect(404)
})
