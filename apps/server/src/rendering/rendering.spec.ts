import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { createTestApp, type TestApp, type TestPerson } from '../testing/test-app.js'

let test: TestApp
let prometheus: Server
let asked: URL[] = []
let sam: TestPerson

beforeAll(async () => {
  prometheus = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://prometheus.test')
    asked.push(url)
    const refused = url.searchParams.get('query') === 'broken('
    response.end(
      JSON.stringify(
        refused
          ? { status: 'error', error: 'unclosed bracket' }
          : {
              status: 'success',
              data: { result: [{ metric: { __name__: 'up', job: 'web' }, values: [[1, '2.5']] }] },
            },
      ),
    )
  })
  await new Promise<void>((resolve) => prometheus.listen(0, '127.0.0.1', resolve))
  test = await createTestApp({
    PROMETHEUS_URL: `http://127.0.0.1:${(prometheus.address() as AddressInfo).port}/`,
  })
  sam = await test.person('sam')
})
afterAll(async () => {
  await test.close()
  prometheus.close()
})

const create = async (kind: string, content: string): Promise<string> =>
  (await sam.post('/api/artefacts', { kind, title: 'Invoice', content }).expect(201)).body.id

describe('a Typst document', () => {
  it('is shown as pages and downloaded as a PDF', async () => {
    const id = await create('typst', '= Invoice\n#pagebreak()\nTotal')

    const shown = await sam.get(`/api/artefacts/${id}/versions/1/typst`).expect(200)
    const pdf = await sam.get(`/api/artefacts/${id}/versions/1/typst.pdf`).buffer(true).expect(200)

    expect(shown.body).toMatchObject({ shownVersion: 1, diagnostics: [] })
    expect(shown.body.pages).toHaveLength(2)
    expect(shown.body.pages[0]).toMatch(/^<svg/)
    expect(pdf.body.subarray(0, 5).toString()).toBe('%PDF-')
    expect(pdf.headers['content-disposition']).toContain("filename*=UTF-8''Invoice.pdf")
  })

  it('keeps showing the last version that compiles, with what is wrong in the new one', async () => {
    const id = await create('typst', '= Invoice')
    await sam
      .post(`/api/artefacts/${id}/versions?base=1`)
      .type('application/octet-stream')
      .send('= Invoice\n#missing()')
      .expect(201)

    const shown = await sam.get(`/api/artefacts/${id}/versions/2/typst`).expect(200)

    expect(shown.body.shownVersion).toBe(1)
    expect(shown.body.diagnostics).toEqual([{ line: 2, column: 2, message: 'unknown variable: missing' }])
  })

  it('cannot read files of the server', async () => {
    const shown = await sam.post('/api/typst', { source: '#read("/etc/hostname")' }).expect(200)

    expect(shown.body.pages).toEqual([])
    expect(shown.body.diagnostics).toHaveLength(1)
  })
})

describe('a dashboard panel', () => {
  const dashboard = (expr: string, type = 'prometheus') =>
    create(
      'dashboard',
      JSON.stringify({
        title: 'Retries',
        panels: [{ id: 1, type: 'row', panels: [{ id: 7, datasource: { type }, targets: [{ expr }] }] }],
      }),
    )

  it('gives its series over the chosen time', async () => {
    const id = await dashboard('up')
    asked = []

    const { body } = await sam.get(`/api/artefacts/${id}/versions/1/panels/7?range=1h`).expect(200)

    expect(body).toEqual([{ name: 'job=web', points: [[1000, 2.5]] }])
    const parameters = asked[0]?.searchParams
    expect(Number(parameters?.get('end')) - Number(parameters?.get('start'))).toBe(3600)
  })

  it('says why it has no series', async () => {
    const refused = await sam
      .get(`/api/artefacts/${await dashboard('broken(')}/versions/1/panels/7`)
      .expect(400)
    expect(refused.body.message).toContain('unclosed bracket')

    await sam.get(`/api/artefacts/${await dashboard('up', 'loki')}/versions/1/panels/7`).expect(400)
    await sam.get(`/api/artefacts/${await dashboard('up')}/versions/1/panels/8`).expect(404)
  })
})

it('shows an artboard by itself, without scripts reaching the app', async () => {
  const design = {
    pages: [{ id: 'p1', items: [{ id: 'a1', type: 'artboard', name: 'Login', html: '<p>Hi' }] }],
  }
  const id = await create('design', JSON.stringify(design))

  const artboard = await sam.get(`/api/artefacts/${id}/versions/1/artboards/a1`).expect(200)
  const outline = await sam.get(`/api/artefacts/${id}/versions/1/content?html=false`).expect(200)

  expect(artboard.text).toBe('<p>Hi')
  expect(artboard.headers['content-security-policy']).toMatch(/^sandbox allow-scripts;/)
  expect(outline.body.pages[0].items[0]).not.toHaveProperty('html')
  await sam.get(`/api/artefacts/${id}/versions/1/artboards/a1/image`).expect(503)
  const latest = await sam.get(`/api/artefacts/${id}/versions/latest/artboards/a1/image`).expect(302)
  expect(latest.headers['location']).toBe(`/api/artefacts/${id}/versions/1/artboards/a1/image`)
})
