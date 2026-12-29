import { Logger } from '@nestjs/common'
import request from 'supertest'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'

import { createTestApp, ORIGIN, type TestApp } from '../testing/test-app.js'

let test: TestApp

beforeAll(async () => {
  test = await createTestApp()
})
afterAll(() => test.close())

async function followProvider(next: string) {
  const agent = request.agent(test.server)
  const start = await agent.get(`/api/auth/sign-in?next=${encodeURIComponent(next)}`).expect(302)
  const provider = await fetch(String(start.headers['location']), { redirect: 'manual' })
  const callback = new URL(provider.headers.get('location') ?? '')

  return { agent, callback: `${callback.pathname}${callback.search}` }
}

it('signs a person in and returns them to the page they asked for', async () => {
  test.issuer.signInAs('sam', 'Sam')
  const { agent, callback } = await followProvider('/pages/releasing')

  const done = await agent.get(callback).expect(302)

  expect(done.headers['location']).toBe('/pages/releasing')
  await agent.get('/api/auth/me').expect(200, { name: 'Sam' })
})

it('logs why the provider cannot be used', async () => {
  const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined)
  const misnamed = await createTestApp({ OIDC_ISSUER: `${test.issuer.url}missing/` })

  try {
    const refused = await request(misnamed.server).get('/api/auth/sign-in').expect(503)

    expect(refused.body.code).toBe('provider_unreachable')
    expect(log.mock.calls.flat().join(' ')).toMatch(/\/missing\/.*unexpected HTTP response status code/s)
  } finally {
    log.mockRestore()
    await misnamed.close()
  }
})

it('logs why the provider refused a sign-in, without the code', async () => {
  const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined)
  const { agent, callback } = await followProvider('/')

  try {
    await agent.get(callback.replace(/code=[^&]+/, 'code=used-before')).expect(400)

    const logged = log.mock.calls.flat().join(' ')
    expect(logged).toContain('The identity provider refused a sign-in: ')
    expect(logged).not.toContain('used-before')
  } finally {
    log.mockRestore()
  }
})

it('never returns a person to another site after signing in', async () => {
  const { agent, callback } = await followProvider('https://elsewhere.example/steal')

  const done = await agent.get(callback).expect(302)

  expect(done.headers['location']).toBe('/')
})

it('refuses a sign-in finished in another browser', async () => {
  const { callback } = await followProvider('/')

  const refused = await request(test.server).get(callback).expect(400)

  expect(refused.body.code).toBe('sign_in_expired')
})

it('refuses a request without a session', async () => {
  await request(test.server).get('/api/groups').expect(401)
})

it('refuses a change sent from another site with the person’s cookie', async () => {
  const sam = await test.person('sam')

  await sam.post('/api/groups', { name: 'Work' }).set('Origin', 'https://elsewhere.example').expect(403)
  await sam.post('/api/groups', { name: 'Work' }).set('Origin', ORIGIN).expect(201)
})

it('ends the session on sign out and after 30 days', async () => {
  const sam = await test.person('sam')
  const alex = await test.person('alex')

  await sam.post('/api/auth/sign-out').expect(204)
  await sam.get('/api/auth/me').expect(401)
  await alex.get('/api/auth/me').expect(200)
  test.clock.advance(30 * 86_400 + 1)
  await alex.get('/api/auth/me').expect(401)
})
