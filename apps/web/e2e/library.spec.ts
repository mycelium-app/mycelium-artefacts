import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'

import { fillHarbour, type Harbour } from './harbour'
import { DESKTOP, openStudio, PHONE, sidewaysOverflow, type Studio } from './harness'

let studio: Studio
let harbour: Harbour

beforeAll(async () => {
  studio = await openStudio()
  harbour = await fillHarbour(studio)
})

beforeEach(() => {
  studio.problems.length = 0
})

afterAll(() => studio?.close())

it('fits every screen in 360 and 1280 pixels, with its frame and as a bare content view', async () => {
  const paths = [
    '/artefacts',
    `/collections/${harbour.harbour}`,
    `/pages/${harbour.releasing}`,
    `/pages/${harbour.releasing}?panel=history`,
    '/search?q=retry',
    '/starred',
    '/settings',
  ]
  const views = paths.flatMap((path) => [path, `/content${path}`])

  for (const viewport of [DESKTOP, PHONE]) {
    const pages = await Promise.all(views.map((path) => studio.open(path, viewport)))
    expect(await Promise.all(pages.map(sidewaysOverflow))).toEqual(views.map(() => 0))
    await Promise.all(pages.map((page) => page.close()))
  }

  expect(studio.problems).toEqual([])
}, 40_000)

it('opens the start page from an old link to the import', async () => {
  const page = await studio.open('/import')
  await page.getByRole('main').getByRole('button', { name: 'New' }).waitFor()

  expect(new URL(page.url()).pathname).toBe('/')
})

it('shows no sidebar or header in a bare content view, also after following a link', async () => {
  const page = await studio.open(`/content/pages/${harbour.releasing}`)
  await page.getByRole('main').getByRole('link', { name: 'Architecture', exact: true }).click()
  await page.getByText('A failed webhook waits').waitFor()

  expect(new URL(page.url()).pathname).toBe(`/content/pages/${harbour.architecture}`)
  expect(await page.getByRole('complementary').count()).toBe(0)
  expect(await page.getByRole('button', { name: 'More for this page' }).count()).toBe(0)
})

it('lets another app edit a page and jump to its headings in a web view beside its own sidebar', async () => {
  const page = await studio.open(`/content/pages/${harbour.releasing}`, { width: 964, height: 746 })

  await page.getByRole('navigation', { name: 'On this page' }).getByRole('link', { name: 'Tag it' }).waitFor()
  expect(await page.getByRole('textbox', { name: 'Page text' }).isEditable()).toBe(true)
})

it('opens the pages inside a collection or page when it is shown', async () => {
  const page = await studio.open(`/collections/${harbour.harbour}`)
  const sidebar = page.getByRole('complementary')

  await sidebar.getByRole('link', { name: 'Releasing', exact: true }).click()
  await sidebar.getByRole('link', { name: 'After publishing' }).waitFor()
  await sidebar.getByRole('button', { name: 'Pages inside Releasing' }).click()

  await sidebar.getByRole('link', { name: 'After publishing' }).waitFor({ state: 'detached' })
})

it('narrows artefacts by kind and group', async () => {
  const page = await studio.open('/artefacts')
  const cards = page.getByRole('main').getByRole('listitem')
  expect(await cards.count()).toBe(8)

  await page.getByRole('button', { name: /^Kind/ }).click()
  await page.getByRole('option', { name: 'Slides' }).click()
  await expect.poll(() => cards.count()).toBe(2)
  await page.getByRole('button', { name: /^Group/ }).click()
  await page.getByRole('option', { name: 'Home' }).click()

  await expect.poll(() => cards.allTextContents()).toEqual([expect.stringContaining('Year in review')])
})

it('shows a new artefact in an open window without a reload', async () => {
  const page = await studio.open('/artefacts')

  const { body } = await studio.sam
    .post('/api/artefacts', { kind: 'markdown', title: 'Fresh notes' })
    .expect(201)
  await page.getByRole('link', { name: /Fresh notes/ }).waitFor()
  await studio.sam.delete(`/api/artefacts/${body.id}`).expect(204)

  await page.getByRole('link', { name: /Fresh notes/ }).waitFor({ state: 'detached' })
})

it('creates a collection, and starts its form empty again for the next one', async () => {
  const page = await studio.open('/artefacts')
  const openForm = async () => {
    await page.getByRole('complementary').getByRole('button', { name: 'New page or artefact' }).click()
    await page.getByRole('menuitem', { name: 'Collection' }).click()
  }

  await openForm()
  await page.getByRole('button', { name: 'Create' }).click()
  await page.getByRole('alert').getByText('Enter a name.').waitFor()
  await page.getByRole('textbox', { name: 'Name' }).fill('atlas')
  await page.getByRole('radio', { name: 'Rocket' }).check({ force: true })
  await page.getByRole('button', { name: 'Create' }).click()
  await page.getByRole('main').getByRole('heading', { name: 'atlas' }).waitFor()
  await openForm()

  expect(await page.getByRole('textbox', { name: 'Name' }).inputValue()).toBe('')
  expect(await page.getByRole('radio', { name: 'Rocket' }).isChecked()).toBe(false)
})

it('fills the edit form from the collection it is opened on', async () => {
  const page = await studio.open(`/collections/${harbour.harbour}`)
  const edit = async (name: string) => {
    await page.getByRole('button', { name: `More for ${name}` }).click()
    await page.getByRole('menuitem', { name: 'Edit' }).click()
  }
  await edit('harbour')
  await page.getByRole('textbox', { name: 'Name' }).fill('typed, then left')
  await page.getByRole('button', { name: 'Cancel' }).click()

  await page.getByRole('complementary').getByRole('link', { name: 'tidepool' }).click()
  await edit('tidepool')

  expect(await page.getByRole('textbox', { name: 'Name' }).inputValue()).toBe('tidepool')
  expect(await page.getByRole('textbox', { name: 'Description' }).inputValue()).toBe('')
  expect(await page.getByRole('radio', { name: 'Box' }).isChecked()).toBe(true)
  expect(await page.getByRole('radio', { name: 'Green' }).isChecked()).toBe(true)
})

it('opens a list upwards at the bottom of the window, and its last option can be chosen', async () => {
  const page = await studio.open(`/pages/${harbour.architecture}`, { width: 360, height: 420 })
  await page.getByRole('button', { name: 'More for this page' }).click()
  await page.getByRole('menuitem', { name: 'Move to' }).click()
  const field = page.getByRole('button', { name: /^Inside/ })
  await field.scrollIntoViewIfNeeded()
  await field.click()
  const list = page.getByRole('listbox', { name: 'Inside' })

  const [above, below] = await Promise.all([list.boundingBox(), field.boundingBox()])
  expect((above?.y ?? 0) + (above?.height ?? 0)).toBeLessThanOrEqual(below?.y ?? 0)
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')

  await expect.poll(() => field.textContent()).toContain('Known failures')
})

it('finds pages and artefacts while typing, and opens the first with Enter', async () => {
  const page = await studio.open('/')
  await page.getByRole('complementary').getByRole('link', { name: 'Search' }).click()

  await page.keyboard.type('16 seconds')
  await page
    .getByRole('main')
    .getByRole('link', { name: /Architecture/ })
    .waitFor()
  await page.keyboard.press('Enter')

  await expect.poll(() => new URL(page.url()).pathname).toBe(`/pages/${harbour.architecture}`)
})

it('uploads a file and opens it', async () => {
  const page = await studio.open('/artefacts')
  const choosing = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'New', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Upload a file' }).click()

  await (
    await choosing
  ).setFiles({ name: 'quote.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7') })

  await expect.poll(() => page.url()).toContain('/artefacts/')
  const { body } = await studio.sam.get('/api/artefacts')
  expect((body as { title: string }[]).map(({ title }) => title)).toContain('quote.pdf')
})

it('lists starred pages, artefacts and collections together, and drops one when its star goes', async () => {
  await studio.sam.put(`/api/stars/page/${harbour.architecture}`, {}).expect(204)
  await studio.sam.put(`/api/stars/artefact/${harbour.screens}`, {}).expect(204)
  await studio.sam.put(`/api/stars/collection/${harbour.harbour}`, {}).expect(204)
  const page = await studio.open('/')
  await page.getByRole('link', { name: 'Starred' }).click()
  const titles = () => page.getByRole('main').getByRole('listitem').getByRole('link').allInnerTexts()
  await page.getByRole('heading', { name: 'Starred' }).waitFor()

  expect((await titles()).map((text) => text.split('\n')[0])).toEqual([
    'harbour',
    'Webhook retry screens',
    'Architecture',
  ])
  await studio.sam.delete(`/api/stars/artefact/${harbour.screens}`)
  await expect.poll(async () => (await titles()).length).toBe(2)
})
