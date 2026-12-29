import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'

import { fillHarbour, type Harbour } from './harbour'
import { DESKTOP, openStudio, PHONE, sidewaysOverflow, type Studio } from './harness'

const SITE = 'http://harbour.pages.test'

let studio: Studio
let harbour: Harbour

beforeAll(async () => {
  studio = await openStudio()
  harbour = await fillHarbour(studio)
  await studio.sam.put(`/api/addresses/collection/${harbour.harbour}`, { isPublic: true }).expect(200)
})

beforeEach(() => {
  studio.problems.length = 0
})

afterAll(() => studio?.close())

const publish = async (kind: string, id: string): Promise<string> =>
  (await studio.sam.put(`/api/addresses/${kind}/${id}`, { isPublic: true }).expect(200)).body.url

it('shows a collection to a visitor, and leads to its pages and artefacts', async () => {
  const page = await studio.visit(SITE)
  await page.getByRole('heading', { name: 'harbour', level: 1 }).waitFor()
  await page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: 'Releasing' }).click()
  await page.getByRole('heading', { name: 'Releasing', level: 1 }).waitFor()
  await page.getByText('Edited 4 January').or(page.getByText('Edited 11:20 UTC')).waitFor()
  await page.getByRole('navigation', { name: 'On this page' }).getByRole('link', { name: 'Tag it' }).waitFor()

  await page.getByRole('main').getByRole('link', { name: 'Architecture', exact: true }).click()
  await page.getByText('A failed webhook waits').waitFor()
  await page.goBack()
  await page.getByRole('link', { name: /Webhook retry screens/ }).click()
  await page.frameLocator('iframe').first().getByRole('heading', { name: 'Failed deliveries' }).waitFor()

  expect(await page.getByRole('button', { name: 'Share' }).count()).toBe(0)
  expect(studio.problems).toEqual([])
})

it('fits both sizes, with the pages behind a button on a phone', async () => {
  for (const viewport of [DESKTOP, PHONE]) {
    const page = await studio.visit(`${SITE}/${harbour.releasing}`, viewport)
    await page.getByText('Never tag on a Friday').waitFor()
    expect(await sidewaysOverflow(page)).toBe(0)
  }

  const page = await studio.visit(SITE, PHONE)
  await page.getByRole('button', { name: 'Pages' }).click()
  await page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: 'Architecture' }).click()
  await page.getByText('A failed webhook waits').waitFor()
  expect(await page.getByRole('navigation', { name: 'Pages' }).count()).toBe(0)
})

it('finds words in its pages', async () => {
  const page = await studio.visit(SITE)
  await page.getByRole('link', { name: 'Search' }).click()
  await page.getByRole('searchbox', { name: 'Search' }).fill('customer')
  await page
    .getByRole('main')
    .getByRole('link', { name: /Queues/ })
    .click()

  await page.getByText('One queue for each customer.').waitFor()
})

it('shows a change at once, and closes when the link is no longer public', async () => {
  const address = await publish('page', harbour.architecture)
  const page = await studio.visit(address)
  await page.getByText('A failed webhook waits').waitFor()

  await studio.sam.patch(`/api/pages/${harbour.architecture}`, { title: 'How it works' }).expect(200)
  await page.getByRole('heading', { name: 'How it works', level: 1 }).waitFor()

  await studio.sam.put(`/api/addresses/page/${harbour.architecture}`, { isPublic: false }).expect(200)
  await page.getByRole('heading', { name: 'How it works' }).waitFor({ state: 'detached' })
})

it('shows only the name of a private artefact in a public page', async () => {
  const { sam } = studio
  const secret = await sam
    .post('/api/artefacts', { kind: 'markdown', title: 'Price list', content: 'Forty' })
    .expect(201)
  const made = await sam
    .post('/api/pages', {
      title: 'Offer',
      collectionId: harbour.harbour,
      body: `![Old name](artefact:${secret.body.id})`,
    })
    .expect(201)
  const page = await studio.visit(await publish('page', made.body.id))

  await page.getByText('Price list').waitFor()
  expect(await page.getByRole('link', { name: /Price list/ }).count()).toBe(0)
})

it('fills the window with a public artefact of every kind', async () => {
  const kinds = {
    page: '<h1>Votes</h1>',
    markdown: '# Notes',
    typst: undefined,
    slides: undefined,
    dashboard: undefined,
    motion: undefined,
    design_system: undefined,
    drawing: undefined,
    doc: undefined,
  }

  for (const [kind, content] of Object.entries(kinds)) {
    const { body } = await studio.sam
      .post('/api/artefacts', { kind, title: `A ${kind}`, content })
      .expect(201)
    const page = await studio.visit(await publish('artefact', body.id), PHONE)
    await page.locator('main .view > *').first().waitFor()
    expect(await page.getByRole('complementary').count()).toBe(0)
    expect(await sidewaysOverflow(page)).toBe(0)
    await page.close()
  }

  expect(studio.problems.filter((each) => !/unload|srcdoc/.test(each))).toEqual([])
}, 40_000)
