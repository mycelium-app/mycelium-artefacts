import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import type { Page } from 'playwright-core'

import { fillHarbour, type Harbour } from './harbour'
import { openStudio, PHONE, type Studio } from './harness'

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

async function newPage(title: string, body = ''): Promise<string> {
  const answer = await studio.sam
    .post('/api/pages', { collectionId: harbour.harbour, title, body })
    .expect(201)

  return (answer.body as { id: string }).id
}

function bodyOf(id: string): Promise<string> {
  return studio.sam.get(`/api/pages/${id}`).then(({ body }) => (body as { body: string }).body)
}

const textOf = (page: Page) => page.getByRole('textbox', { name: 'Page text' })

it('shows what one window types in every other window, and saves it as Markdown', async () => {
  const id = await newPage('Shared notes')
  const [first, second] = await Promise.all([studio.open(`/pages/${id}`), studio.open(`/pages/${id}`)])
  await textOf(second).waitFor()

  await textOf(first).click()
  await first.keyboard.type('## Plan\nShip it **today**')

  await second.getByRole('heading', { name: 'Plan' }).waitFor()
  await second.getByText('Ship it today').waitFor()
  await expect.poll(() => bodyOf(id)).toBe('## Plan\n\nShip it **today**')
  expect(studio.problems).toEqual([])
})

it('inserts a to-do list from the menu, and ticks it', async () => {
  const id = await newPage('Chores')
  const page = await studio.open(`/pages/${id}`)
  await textOf(page).click()

  await page.keyboard.type('/to-do')
  await page.getByRole('option', { name: 'To-do list' }).waitFor()
  await page.keyboard.press('Enter')
  await page.keyboard.type('Sweep')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Dust')
  await page.getByRole('checkbox', { name: 'Sweep' }).click()

  await expect
    .poll(() => page.getByRole('checkbox', { name: 'Sweep' }).getAttribute('aria-checked'))
    .toBe('true')
  await expect.poll(() => bodyOf(id)).toBe('- [x] Sweep\n- [ ] Dust')
})

it('embeds an artefact and links a page, found by typing their names', async () => {
  const id = await newPage('Overview')
  const page = await studio.open(`/pages/${id}`)
  await textOf(page).click()

  await page.keyboard.type('/artefact')
  await page.keyboard.press('Enter')
  await page.keyboard.type('webhook')
  await page.getByRole('option', { name: 'Webhook retry screens' }).click()
  await page.getByRole('link', { name: 'Webhook retry screens Design' }).waitFor()
  await page.keyboard.type('See /page')
  await page.keyboard.press('Enter')
  await page.keyboard.type('archi')
  await page.keyboard.press('Enter')

  await expect
    .poll(() => bodyOf(id))
    .toBe(
      `![Webhook retry screens](artefact:${harbour.screens})\n\nSee [Architecture](page:${harbour.architecture}) `,
    )
})

it('closes the insert menu with Escape and keeps the text', async () => {
  const id = await newPage('Paths')
  const page = await studio.open(`/pages/${id}`)
  await textOf(page).click()
  await page.keyboard.type('/')
  await page.getByRole('listbox', { name: 'Insert' }).waitFor()

  await page.keyboard.press('Escape')
  await page.keyboard.type('usr')

  expect(await page.getByRole('listbox', { name: 'Insert' }).count()).toBe(0)
  await expect.poll(() => bodyOf(id)).toBe('/usr')
})

it('moves, copies and deletes a block from the handle beside it', async () => {
  const id = await newPage('Order', 'One\n\nTwo\n\nThree')
  const page = await studio.open(`/pages/${id}`)
  const choose = async (block: string, item: string) => {
    await page.getByText(block, { exact: true }).first().hover()
    await page.getByRole('button', { name: 'Move, or open the block menu' }).click()
    await page.getByRole('menuitem', { name: item }).click()
  }

  await choose('One', 'Move down')
  await expect.poll(() => bodyOf(id)).toBe('Two\n\nOne\n\nThree')
  await choose('Three', 'Delete')
  await choose('Two', 'Duplicate')

  await expect.poll(() => bodyOf(id)).toBe('Two\n\nTwo\n\nOne')
})

it('adds a block below with the insert menu open', async () => {
  const id = await newPage('Below', 'One\n\nTwo')
  const page = await studio.open(`/pages/${id}`)
  await page.getByText('One', { exact: true }).hover()

  await page.getByRole('button', { name: 'Add a block below' }).click()
  await page.getByRole('option', { name: 'Heading' }).click()
  await page.keyboard.type('Middle')

  await expect.poll(() => bodyOf(id)).toBe('One\n\n## Middle\n\nTwo')
})

it('turns a pasted address of the app into a link with its title', async () => {
  const id = await newPage('Pasted')
  const page = await studio.open(`/pages/${id}`)
  await textOf(page).click()
  await page.keyboard.type('Read ')

  await textOf(page).evaluate((editor, path) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', location.origin + path)
    editor.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  }, `/pages/${harbour.architecture}`)

  await expect.poll(() => bodyOf(id)).toBe(`Read [Architecture](page:${harbour.architecture})`)
})

it('opens a linked page in the same window', async () => {
  const page = await studio.open(`/pages/${harbour.releasing}`)

  await textOf(page).getByRole('link', { name: 'Architecture' }).click()

  await expect.poll(() => new URL(page.url()).pathname).toBe(`/pages/${harbour.architecture}`)
  await page.getByText('A failed webhook waits').waitFor()
})

it('renames a page everywhere at once, and never saves an empty title', async () => {
  const id = await newPage('Draft')
  const [page, other] = await Promise.all([studio.open(`/pages/${id}`), studio.open(`/pages/${id}`)])
  const title = page.getByRole('textbox', { name: 'Title' })

  await title.fill('Final')
  await title.press('Enter')
  await other.getByRole('complementary').getByRole('link', { name: 'Final' }).waitFor()
  await title.fill('  ')
  await title.blur()

  expect(await title.inputValue()).toBe('Final')
  expect((await studio.sam.get(`/api/pages/${id}`)).body).toMatchObject({ title: 'Final' })
})

it('shows what a version changed, and restores an older one', async () => {
  const id = await newPage('Rules', 'Never tag late.')
  const page = await studio.open(`/pages/${id}`)
  await textOf(page).waitFor()
  studio.app.clock.advance(60 * 60)
  await page.getByText('Never tag late.').click()
  await page.keyboard.press('End')
  await page.keyboard.type(' Never tag on a Friday.')
  await expect.poll(() => bodyOf(id)).toBe('Never tag late. Never tag on a Friday.')

  await page.getByRole('button', { name: 'History' }).click()
  const history = page.getByRole('region', { name: 'History' })
  await expect.poll(() => history.getByRole('button', { name: /UTC/ }).count()).toBe(2)
  await expect.poll(() => page.locator('.added').allTextContents()).toEqual([' Never tag on a Friday.'])
  expect(await page.getByRole('button', { name: 'Restore this version' }).count()).toBe(0)
  await history.getByRole('button', { name: /Created by you/ }).click()
  await page.getByRole('button', { name: 'Restore this version' }).click()

  await expect.poll(() => bodyOf(id)).toBe('Never tag late.')
  expect(await textOf(page).textContent()).toBe('Never tag late.')
})

it('says so and offers to try again when a change is refused', async () => {
  const page = await studio.open(`/pages/${harbour.architecture}`)
  const star = page.getByRole('button', { name: 'Star' })
  await page.route('**/api/stars/**', (route) => route.abort())

  await star.click()
  await page.getByRole('alert').getByText('The star was not saved.').waitFor()
  expect(await star.getAttribute('aria-pressed')).toBe('false')
  await page.unroute('**/api/stars/**')
  await page.getByRole('button', { name: 'Try again' }).click()

  await expect.poll(() => star.getAttribute('aria-pressed')).toBe('true')
  await expect
    .poll(async () => (await studio.sam.get(`/api/pages/${harbour.architecture}`)).body.isStarred)
    .toBe(true)
})

it('moves a page into another, and deletes it with what is inside', async () => {
  const id = await newPage('Roof')
  const page = await studio.open(`/pages/${id}`)
  const menu = page.getByRole('button', { name: 'More for this page' })

  await menu.click()
  await page.getByRole('menuitem', { name: 'Move to' }).click()
  await page.getByRole('button', { name: /^Collection/ }).click()
  await page.getByRole('option', { name: 'Handbook' }).click()
  await page.getByRole('button', { name: /^Inside/ }).click()
  await page.getByRole('option', { name: 'Holidays' }).click()
  await page.getByRole('button', { name: 'Move', exact: true }).click()
  await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Handbook' }).waitFor()
  await expect.poll(async () => (await studio.sam.get(`/api/pages/${id}`)).body.parentId).not.toBeNull()
  await menu.click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  await page.getByRole('dialog', { name: 'Delete Roof?' }).getByRole('button', { name: 'Delete' }).click()

  await page.getByRole('heading', { name: 'Handbook' }).waitFor()
  await studio.sam.get(`/api/pages/${id}`).expect(404)
})

it('leaves a page deleted elsewhere', async () => {
  const id = await newPage('Gone soon')
  const page = await studio.open(`/pages/${id}`)
  await textOf(page).waitFor()

  await studio.sam.delete(`/api/pages/${id}`).expect(204)

  await page.getByRole('heading', { name: 'Not found' }).waitFor()
})

it('formats selected text from the bar above it, with the pointer and with the keyboard alone', async () => {
  const id = await newPage('Formatted', 'Ship it today')
  const page = await studio.open(`/pages/${id}`)
  const bar = page.getByRole('toolbar', { name: 'Format text' })
  await page.getByText('Ship it today').dblclick({ position: { x: 12, y: 10 } })

  await bar.getByRole('button', { name: 'Bold' }).click()
  await expect.poll(() => bodyOf(id)).toBe('**Ship** it today')
  expect(await bar.getByRole('button', { name: 'Bold' }).getAttribute('aria-pressed')).toBe('true')

  await page.keyboard.press('Alt+F10')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Enter')
  await page.getByRole('dialog', { name: 'Link' }).getByRole('textbox', { name: 'Address' }).waitFor()
  await page.keyboard.press('Enter')
  await page.getByRole('alert').getByText('Enter an address').waitFor()
  await page.keyboard.type('example.com/plan')
  await page.keyboard.press('Enter')
  await expect.poll(() => bodyOf(id)).toBe('[**Ship**](https://example.com/plan) it today')

  await bar.getByRole('button', { name: 'Text style: Text' }).click()
  await page.getByRole('option', { name: 'Heading 3' }).click()
  await expect.poll(() => bodyOf(id)).toBe('### [**Ship**](https://example.com/plan) it today')

  await page.keyboard.press('Escape')
  await expect.poll(() => bar.count()).toBe(0)
  expect(studio.problems).toEqual([])
})

it('keeps the format bar inside a phone screen', async () => {
  const id = await newPage('Small', 'Ship it today')
  const page = await studio.open(`/pages/${id}`, PHONE)
  await page.getByText('Ship it today').dblclick({ position: { x: 12, y: 10 } })

  const box = await page.getByRole('toolbar', { name: 'Format text' }).boundingBox()

  expect(box).toMatchObject({ x: 0, width: PHONE.width })
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBe(PHONE.height)
})
