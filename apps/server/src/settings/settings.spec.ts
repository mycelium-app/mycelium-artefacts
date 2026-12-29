import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'

import { createTestApp, type TestApp, type TestPerson } from '../testing/test-app.js'

let test: TestApp
let sam: TestPerson
let people = 0

beforeAll(async () => {
  test = await createTestApp()
})
beforeEach(async () => {
  sam = await test.person(`sam-${(people += 1)}`)
})
afterAll(() => test.close())

const create = async (person: TestPerson, kind: string, more = {}) =>
  (await person.post('/api/artefacts', { kind, title: 'Harbour', ...more }).expect(201)).body

it('keeps the appearance a person chooses', async () => {
  expect((await sam.get('/api/settings').expect(200)).body).toMatchObject({
    appearance: 'system',
    designSystemId: null,
  })

  await sam.patch('/api/settings', { appearance: 'light' }).expect(200)

  expect((await sam.get('/api/settings').expect(200)).body.appearance).toBe('light')
})

it('gives new designs the design system a person chose, until it is deleted', async () => {
  const system = await create(sam, 'design_system')
  await sam.patch('/api/settings', { designSystemId: system.id }).expect(200)

  expect((await create(sam, 'design')).designSystemId).toBe(system.id)
  expect((await create(sam, 'design', { designSystemId: null })).designSystemId).toBeNull()
  expect((await create(sam, 'page')).designSystemId).toBeNull()

  await sam.delete(`/api/artefacts/${system.id}`).expect(204)

  expect((await sam.get('/api/settings').expect(200)).body.designSystemId).toBeNull()
  expect((await create(sam, 'design')).designSystemId).toBeNull()
})

it('refuses something that is not a design system of this person', async () => {
  const alex = await test.person('alex')
  const theirs = await create(alex, 'design_system')
  const page = await create(sam, 'page')

  await sam.patch('/api/settings', { designSystemId: theirs.id }).expect(404)
  await sam.patch('/api/settings', { designSystemId: page.id }).expect(400)
})
