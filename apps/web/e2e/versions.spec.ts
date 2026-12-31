import { openLivePage } from '@artefacts/server/testing/live-page'
import type { Page } from 'playwright-core'
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'

import { fillHarbour, type Harbour } from './harbour'
import { DESKTOP, openStudio, PHONE, sidewaysOverflow, type Studio } from './harness'

const DAY = 86_400
const NO_CONTENT = { type: 'application/octet-stream' }

let studio: Studio
let harbour: Harbour

beforeAll(async () => {
  studio = await openStudio()
  harbour = await fillHarbour(studio)
})
beforeEach(async () => {
  studio.problems.length = 0
  await studio.sam.put('/api/settings/versions-to-keep', { rule: 'all' }).expect(204)
})
afterAll(() => studio?.close())

async function newArtefact(title: string, contents: string[]): Promise<string> {
  const created = await studio.sam
    .post('/api/artefacts', { kind: 'markdown', title, content: contents[0] })
    .expect(201)

  for (const content of contents.slice(1)) {
    const { latestVersion } = (await studio.sam.get(`/api/artefacts/${created.body.id}`).expect(200)).body
    studio.app.clock.advance(DAY)
    await studio.sam
      .post(`/api/artefacts/${created.body.id}/versions?base=${latestVersion}`)
      .type(NO_CONTENT.type)
      .send(content)
      .expect(201)
  }

  return created.body.id
}

const versionsOf = async (path: string): Promise<number[]> =>
  (await studio.sam.get(`${path}/versions`).expect(200)).body.map((each: { version: number }) => each.version)

async function newPage(bodies: string[], keep?: (id: string) => Promise<void>): Promise<string> {
  const created = await studio.sam
    .post('/api/pages', { collectionId: harbour.harbour, title: 'Releasing', body: bodies[0] })
    .expect(201)
  const id = created.body.id

  if (keep) {
    await keep(id)
  }

  const window = openLivePage(await studio.sam.socket(`/api/live/pages/${id}`))
  await expect.poll(() => window.text()).toBe(bodies[0])

  for (const [index, body] of bodies.slice(1).entries()) {
    studio.app.clock.advance(20 * 60)
    window.write(body)
    await expect.poll(async () => (await versionsOf(`/api/pages/${id}`)).length).toBe(index + 2)
  }

  window.close()

  return id
}

const ruleButton = (page: Page) => page.getByRole('button', { name: 'Versions to keep' })
const history = (page: Page) => page.getByRole('region', { name: 'History' })

it('asks before a rule deletes older versions, and Cancel keeps them', async () => {
  const id = await newArtefact('Tide table', ['One', 'Two', 'Three'])
  studio.app.clock.advance(4 * DAY)

  const page = await studio.open('/settings')
  await page.getByRole('button', { name: /^Versions to keep/ }).click()
  await page.getByRole('option', { name: 'Last 3 days', exact: true }).click()

  const dialog = page.getByRole('dialog')

  await dialog
    .getByText('2 older versions of 1 artefact or page are deleted now. They can’t be brought back.')
    .waitFor()
  await dialog.getByRole('button', { name: 'Cancel' }).click()

  expect((await studio.sam.get('/api/settings').expect(200)).body.versionsToKeep).toBe('all')
  expect(await versionsOf(`/api/artefacts/${id}`)).toEqual([3, 2, 1])

  await page.getByRole('button', { name: /^Versions to keep/ }).click()
  await page.getByRole('option', { name: 'Last 3 days', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete older versions' }).click()

  await expect.poll(async () => versionsOf(`/api/artefacts/${id}`)).toEqual([3])
  expect((await studio.sam.get('/api/settings').expect(200)).body.versionsToKeep).toBe('days_3')
  expect(studio.problems).toEqual([])
})

it('keeps an own rule chosen from the History of a page, and then of an artefact', async () => {
  const pageId = await newPage(['One', 'Two', 'Three'])
  studio.app.clock.advance(4 * DAY)

  const page = await studio.open(`/pages/${pageId}?panel=history`)
  await history(page).getByRole('listitem').last().getByRole('button').click()
  await expect.poll(() => page.locator('.page-text').innerText()).toContain('One')
  await ruleButton(page).click()
  await page.getByRole('option', { name: 'Last 3 days', exact: true }).click()
  await page
    .getByRole('dialog')
    .getByText('2 older versions of this page are deleted now. They can’t be brought back.')
    .waitFor()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete older versions' }).click()

  await expect.poll(async () => versionsOf(`/api/pages/${pageId}`)).toEqual([3])
  await expect.poll(async () => history(page).getByRole('listitem').count()).toBe(1)
  await expect.poll(() => page.locator('.page-text').innerText()).toContain('Three')

  const artefactId = await newArtefact('Tide table', ['One', 'Two', 'Three'])
  studio.app.clock.advance(4 * DAY)

  const artefact = await studio.open(`/artefacts/${artefactId}?panel=history`)
  await ruleButton(artefact).click()
  await artefact.getByRole('option', { name: 'Last 3 days', exact: true }).click()
  await artefact
    .getByRole('dialog')
    .getByText('2 older versions of this artefact are deleted now. They can’t be brought back.')
    .waitFor()
  await artefact.getByRole('dialog').getByRole('button', { name: 'Delete older versions' }).click()

  await expect.poll(async () => versionsOf(`/api/artefacts/${artefactId}`)).toEqual([3])
  expect(studio.problems).toEqual([])
})

it('opens the rule in the History of a page and an artefact without sideways overflow', async () => {
  const pageId = await newPage(['One', 'Two'])
  const artefactId = await newArtefact('Tide table', ['One', 'Two'])
  const views = ['/settings', `/pages/${pageId}?panel=history`, `/artefacts/${artefactId}?panel=history`]

  for (const viewport of [DESKTOP, PHONE]) {
    const pages = await Promise.all(views.map((view) => studio.open(view, viewport)))

    expect(await Promise.all(pages.map(sidewaysOverflow))).toEqual(views.map(() => 0))

    await Promise.all(
      pages.map(async (opened) => {
        const rule = ruleButton(opened)

        if ((await rule.count()) > 0) {
          await rule.click()
          await opened.getByRole('option', { name: 'Newest 20' }).waitFor()
          expect(await sidewaysOverflow(opened)).toBe(0)
        }
      }),
    )
    await Promise.all(pages.map((opened) => opened.close()))
  }

  expect(studio.problems).toEqual([])
})

it('compares a page version with the next older one in the list when a number is missing', async () => {
  const id = await newPage(['One', 'One Two', 'One Three'], async (pageId) => {
    await studio.sam.post(`/api/comments/page/${pageId}`, { body: 'Keep the first.' }).expect(201)
  })

  studio.app.clock.advance(4 * DAY)
  await studio.sam.put(`/api/pages/${id}/versions-to-keep`, { rule: 'days_3', confirmed: true }).expect(204)

  await expect.poll(async () => versionsOf(`/api/pages/${id}`)).toEqual([3, 1])

  const page = await studio.open(`/pages/${id}?panel=history`)

  await expect.poll(async () => history(page).getByRole('listitem').count()).toBe(2)
  await page.locator('.page-text .added').first().waitFor()

  expect(await page.locator('.page-text .removed').count()).toBe(0)
  expect(await page.locator('.page-text').innerText()).toContain('One Three')
  expect(studio.problems).toEqual([])
})
