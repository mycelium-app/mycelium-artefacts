import { mkdtemp, rm } from 'node:fs/promises'
import { once } from 'node:events'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { NestExpressApplication } from '@nestjs/platform-express'
import { Test } from '@nestjs/testing'
import request from 'supertest'
import { WebSocket } from 'ws'

import { AppModule } from '../app.module.js'
import { setUp } from '../app.setup.js'
import type { Person } from '../auth/actor.js'
import { AuthService } from '../auth/auth.service.js'
import { PeopleRepository } from '../auth/people.repository.js'
import { BootService } from '../boot/boot.service.js'
import { CLOCK, type Clock, systemClock } from '../common/clock.js'
import { PAUSE } from '../common/pause.js'
import { CONFIG, loadConfig } from '../config/config.js'
import { SESSION_COOKIE } from '../constants.js'
import { DB, type Db } from '../db/database.js'
import { createTestDatabase } from './test-database.js'
import { TestIssuer } from './test-issuer.js'

export const ORIGIN = 'http://artefacts.test'

export class FixedClock implements Clock {
  private current = new Date('2027-01-04T12:00:00Z')

  now(): Date {
    return this.current
  }

  advance(seconds: number): void {
    this.current = new Date(this.current.getTime() + seconds * 1000)
  }
}

export type TestPerson = Person & {
  cookie: string
  get(path: string): request.Test
  post(path: string, body?: object): request.Test
  put(path: string, body?: object): request.Test
  patch(path: string, body?: object): request.Test
  delete(path: string): request.Test
  socket(path: string): Promise<WebSocket>
}

export type TestApp = {
  app: NestExpressApplication
  server: Server
  db: Db
  clock: FixedClock
  issuer: TestIssuer
  openSocket(path: string, headers: Record<string, string>): Promise<WebSocket>
  person(name: string): Promise<TestPerson>
  close(): Promise<void>
}

export async function createTestApp(
  env: Record<string, string> = {},
  { hasRealClock = false }: { hasRealClock?: boolean } = {},
): Promise<TestApp> {
  const [database, issuer, dataDir] = await Promise.all([
    createTestDatabase(),
    TestIssuer.start(),
    mkdtemp(join(tmpdir(), 'artefacts-test-')),
  ])
  const clock = new FixedClock()
  const config = loadConfig({
    DATABASE_URL: database.url,
    DATA_DIR: dataDir,
    ORIGIN,
    PAGES_DOMAIN: 'pages.test',
    SESSION_SECRET: 'an-invented-secret-for-tests-only-0000',
    OIDC_ISSUER: issuer.url,
    OIDC_CLIENT_ID: 'artefacts',
    ...env,
  })
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(CONFIG)
    .useValue(config)
    .overrideProvider(CLOCK)
    .useValue(hasRealClock ? systemClock : clock)
    .overrideProvider(PAUSE)
    .useValue(() => Promise.resolve())
    .compile()
  const app = module.createNestApplication<NestExpressApplication>({ logger: ['error', 'fatal'] })
  setUp(app)
  await app.init()
  await app.get(BootService).settled()

  const server = app.getHttpServer() as Server
  const openSocket = async (path: string, headers: Record<string, string>) => {
    if (!server.listening) {
      server.listen(0)
      await once(server, 'listening')
    }

    const { port } = server.address() as AddressInfo

    return new WebSocket(`ws://127.0.0.1:${port}${path}`, { headers })
  }

  return {
    app,
    server,
    db: app.get<Db>(DB),
    clock,
    issuer,
    openSocket,
    async person(name) {
      const ownerId = await app.get(PeopleRepository).save({ issuer: issuer.url, subject: name, name })
      const cookie = `${SESSION_COOKIE}=${await app.get(AuthService).createSession(ownerId)}`
      const send = (method: 'get' | 'post' | 'put' | 'patch' | 'delete') => (path: string, body?: object) => {
        const test = request(server)[method](path).set('Cookie', cookie).set('Origin', config.origin)

        return body ? test.send(body) : test
      }

      return {
        kind: 'person',
        ownerId,
        name,
        cookie,
        get: send('get'),
        post: send('post'),
        put: send('put'),
        patch: send('patch'),
        delete: send('delete'),
        socket: (path) => openSocket(path, { cookie, origin: ORIGIN }),
      }
    },
    async close() {
      await app.close()
      await issuer.close()
      await database.drop()
      await rm(dataDir, { recursive: true, force: true })
    },
  }
}
