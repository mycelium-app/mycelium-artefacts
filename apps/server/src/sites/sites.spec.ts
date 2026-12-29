import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { once } from 'node:events'
import { get, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { SESSION_COOKIE } from '../constants.js'
import { ORIGIN, createTestApp, type TestApp, type TestPerson } from '../testing/test-app.js'

let test: TestApp
let web: string
let sam: TestPerson
let harbour: string
let people = 0

beforeAll(async () => {
  web = await mkdtemp(join(tmpdir(), 'artefacts-web-'))
  await writeFile(join(web, 'site.html'), '<!doctype html><title>Artefacts</title>')
  await mkdir(join(web, 'pdfjs/web'), { recursive: true })
  await writeFile(join(web, 'pdfjs/web/viewer.html'), '<!doctype html><title>PDF</title>')
  test = await createTestApp({ WEB_DIR: web, PDFJS_DIR: join(web, 'pdfjs') })
})
beforeEach(async () => {
  sam = await test.person(`sam-${(people += 1)}`)
  harbour = (await sam.post('/api/collections', { name: `harbour ${people}` }).expect(201)).body.id
})
afterAll(async () => {
  await test.close()
  await rm(web, { recursive: true, force: true })
})

const artefact = async (kind: string, content: string, more: object = {}): Promise<string> =>
  (await sam.post('/api/artefacts', { kind, title: 'Login screens', content, ...more }).expect(201)).body.id
const page = async (title: string, body = '', parentId: string | null = null): Promise<string> =>
  (await sam.post('/api/pages', { collectionId: harbour, parentId, title, body }).expect(201)).body.id

const upload = async (type: string): Promise<string> =>
  (
    await sam
      .post(`/api/artefacts/upload?title=Quote&mediaType=${encodeURIComponent(type)}`)
      .type('application/octet-stream')
      .send('content')
      .expect(201)
  ).body.id

async function publish(kind: string, id: string, isPublic = true): Promise<string> {
  const saved = await sam.put(`/api/addresses/${kind}/${id}`, { isPublic }).expect(200)

  return new URL(saved.body.url).host
}

const visit = (host: string, path = '/') => request(test.server).get(path).set('Host', host)

async function signInAt(host: string): Promise<string> {
  const refused = await visit(host).expect(302)
  const entry = new URL(refused.headers['location'] ?? '')
  expect(entry.origin).toBe(ORIGIN)

  const back = await sam.get(entry.pathname + entry.search).expect(302)
  const address = new URL(back.headers['location'] ?? '')
  expect(address.host).toBe(host)

  const entered = await visit(host, address.pathname + address.search).expect(302)

  return String(entered.headers['set-cookie']).split(';')[0] ?? ''
}

describe('addresses', () => {
  it('are suggested from the title, and stay free of each other', async () => {
    const first = await page('Releasing the app!')
    const second = await page('Releasing the app')

    expect((await sam.get(`/api/addresses/page/${first}`).expect(200)).body).toMatchObject({
      name: 'releasing-the-app',
      url: 'http://releasing-the-app.pages.test',
      isPublic: false,
      isSaved: false,
    })

    await publish('page', first)

    expect(await publish('page', second)).toBe('releasing-the-app-2.pages.test')
    await sam.put(`/api/addresses/page/${second}`, { name: 'releasing-the-app' }).expect(409)
    await sam.put(`/api/addresses/page/${second}`, { name: 'not_valid' }).expect(400)
    await sam.delete(`/api/pages/${first}`).expect(204)
    await sam.delete(`/api/pages/${second}`).expect(204)
  })

  it('name what a public link includes, and the artefacts it does not', async () => {
    const hidden = await artefact('markdown', 'x')
    const root = await page('Guide', `![Login screens](artefact:${hidden})`)
    await page('Inside', '', root)

    expect((await sam.get(`/api/addresses/page/${root}`).expect(200)).body).toMatchObject({
      inside: ['Inside'],
      privateArtefacts: [{ id: hidden, title: 'Login screens' }],
    })
  })
})

describe('a public page', () => {
  it('shows itself and the pages inside it, and nothing beside it', async () => {
    const root = await page('Guide', 'Hello')
    const beside = await page('Private notes')
    const host = await publish('page', root)
    const added = await page('Added later', '', root)

    const site = await visit(host, '/_site').expect(200)

    expect(site.body).toMatchObject({
      kind: 'page',
      title: 'Guide',
      isOwner: false,
      pages: [
        { id: root, parentId: null },
        { id: added, parentId: root },
      ],
    })
    await visit(host, `/_site/pages/${added}`).expect(200)
    await visit(host, `/_site/pages/${beside}`).expect(404)
    expect((await visit(host).expect(200)).text).toContain('<title>Guide</title>')
  })

  it('shows only the name of a private artefact in it', async () => {
    const hidden = await artefact('markdown', 'secret words')
    const shown = await artefact('markdown', 'open words')
    const shownHost = await publish('artefact', shown)
    const root = await page('Guide', `![a](artefact:${hidden})\n\n![b](artefact:${shown})`)
    const host = await publish('page', root)

    const { references } = (await visit(host, `/_site/pages/${root}`).expect(200)).body

    expect(references[`artefact:${hidden}`]).toEqual({ title: 'Login screens', artefact: null, url: null })
    expect(references[`artefact:${shown}`]).toMatchObject({
      artefact: { id: shown },
      url: `http://${shownHost}`,
    })
    await visit(host, `/_site/artefacts/${hidden}`).expect(404)
    await visit(host, `/_site/artefacts/${hidden}/versions/1/content`).expect(404)
    expect((await visit(host, `/_site/artefacts/${shown}/versions/1/content`).expect(200)).text).toBe(
      'open words',
    )
  })
})

it('finds words only in what a visitor may open', async () => {
  const root = await page('Guide', 'Tag the release')
  await page('Inside', 'Tag it twice', root)
  await page('Beside', 'Tag nothing')
  const host = await publish('page', root)

  const found = await visit(host, '/_site/search?q=tag').expect(200)

  expect(found.body.map((hit: { title: string }) => hit.title).toSorted()).toEqual(['Guide', 'Inside'])
  expect(JSON.stringify(found.body)).not.toContain('harbour')
})

it('a public collection includes the artefacts in it', async () => {
  const inside = await artefact('markdown', 'words', { collectionId: harbour })
  await page('Guide', `![a](artefact:${inside})`)
  const host = await publish('collection', harbour)

  await visit(host, `/_site/artefacts/${inside}/versions/1/content`).expect(200, 'words')
  expect((await visit(host, '/_site').expect(200)).body.artefacts).toMatchObject([{ id: inside }])
})

describe('an artefact at its address', () => {
  it('never shows visitors an earlier version', async () => {
    const id = await artefact('markdown', 'the old price')
    await sam
      .post(`/api/artefacts/${id}/versions?base=1`)
      .type('application/octet-stream')
      .send('the new price')
      .expect(201)
    const host = await publish('artefact', id)

    await visit(host, `/_site/artefacts/${id}/versions/1/content`).expect(404)
    await visit(host, `/_site/artefacts/${id}/versions/2/content`).expect(200)
  })

  it('runs a web page apart from its site, with its data store', async () => {
    const id = await artefact('page', '<p>Votes</p><script>vote()</script>')
    const host = await publish('artefact', id)

    const frame = await visit(host, `/_site/artefacts/${id}/versions/1/page`).expect(200)

    expect(frame.headers['content-security-policy']).toMatch(
      /^sandbox allow-scripts allow-forms allow-popups;/,
    )
    expect(frame.text).toMatch(/window\.mycelium = [\s\S]*<script>vote\(\)/)

    const save = (cookie: string, origin: string) =>
      request(test.server)
        .put(`/_site/artefacts/${id}/data/choice`)
        .set({ Host: host, Cookie: cookie, Origin: origin })
        .send({ value: 'blue' })
    await save('', `http://${host}`).expect(401)

    await sam.put(`/api/addresses/artefact/${id}`, { isPublic: false }).expect(200)
    const cookie = await signInAt(host)
    await save(cookie, 'http://elsewhere.example.com').expect(403)
    await save(cookie, `http://${host}`).expect(200)

    const data = await visit(host, `/_site/artefacts/${id}/data`).set('Cookie', cookie).expect(200)
    expect(data.body).toMatchObject([{ key: 'choice', value: 'blue' }])
  })

  it('opens only for its owner while it is private', async () => {
    const id = await artefact('markdown', 'x')
    const host = await publish('artefact', id, false)

    await visit(host, '/_site').expect(401)
    const cookie = await signInAt(host)
    expect((await visit(host, '/_site').set('Cookie', cookie).expect(200)).body.isOwner).toBe(true)

    const other = await publish('artefact', await artefact('markdown', 'y'), false)
    await visit(other, '/_site').set('Cookie', cookie).expect(401)

    await sam.post('/api/auth/sign-out').expect(204)
    await visit(host, '/_site').set('Cookie', cookie).expect(401)
  })

  it('is refused to another person who is signed in', async () => {
    const host = await publish('artefact', await artefact('markdown', 'x'), false)
    const alex = await test.person('alex')
    const back = await alex.get(`/api/sites/enter?name=${host.split('.')[0]}`).expect(302)
    const address = new URL(back.headers['location'] ?? '')
    const entered = await visit(host, address.pathname + address.search).expect(302)

    await visit(host)
      .set('Cookie', String(entered.headers['set-cookie']).split(';')[0] ?? '')
      .expect(403)
  })

  it('shows pictures in place and downloads other files', async () => {
    const picture = await visit(await publish('artefact', await upload('image/png'))).expect(200)
    const drawing = await visit(await publish('artefact', await upload('image/svg+xml'))).expect(200)

    expect(picture.headers['content-disposition']).toMatch(/^inline/)
    expect(drawing.headers['content-disposition']).toMatch(/^attachment/)
  })

  it('opens a PDF in the viewer, also from the addresses Mycelium gave it', async () => {
    const host = await publish('artefact', await upload('application/pdf'))

    const shown = await visit(host).expect(302)
    expect(shown.headers['location']).toMatch(/^\/pdfjs\/web\/viewer\.html\?file=/)
    await visit(host, String(shown.headers['location'])).expect(200)

    const old = await visit(host, '/_pdfjs/web/viewer.html?file=%2F%3Fraw%3D1').expect(302)
    expect(old.headers['location']).toBe('/')

    const raw = await visit(host, '/?raw=1').expect(200)
    expect(raw.headers['content-type']).toBe('application/pdf')
    expect(raw.headers['content-disposition']).toMatch(/^inline/)
  })
})

it('keeps the app and its sessions away from the sites', async () => {
  const host = await publish('artefact', await artefact('markdown', 'x'))

  await visit('nothing-here.pages.test').expect(404)
  const inside = await visit(host, '/api/artefacts').set('Cookie', `${SESSION_COOKIE}=x`).expect(200)
  expect(inside.headers['content-type']).toContain('text/html')
  await request(test.server).post('/api/artefacts').set('Host', host).send({}).expect(404)
})

it('sends a signal when what is shown changes', async () => {
  const id = await artefact('markdown', 'x')
  const host = await publish('artefact', id)
  if (!test.server.listening) {
    test.server.listen(0)
    await once(test.server, 'listening')
  }

  const { port } = test.server.address() as AddressInfo
  const listening = get({ port, path: '/_site/changes', headers: { host } })
  const [response] = (await once(listening, 'response')) as [IncomingMessage]
  await once(response, 'data')

  const signal = once(response, 'data')
  await sam.patch(`/api/artefacts/${id}`, { title: 'New name' }).expect(200)

  expect(String(await signal)).toContain('data: artefact')
  listening.destroy()
})
