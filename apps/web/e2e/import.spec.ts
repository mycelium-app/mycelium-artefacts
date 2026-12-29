import { TestMycelium } from '@artefacts/server/testing/test-mycelium'
import { afterEach, beforeEach, expect, it } from 'vitest'

import { DESKTOP, openStudio, PHONE, sidewaysOverflow, type Studio } from './harness'

let mycelium: TestMycelium
let studio: Studio

beforeEach(async () => {
  mycelium = await TestMycelium.start()
  mycelium.artefact('markdown', 'Tide table', ['# Tides'], { public: true })
  mycelium.artefact('drawing', 'Old sketch.excalidraw', ['{"elements":'])
  studio = await openStudio({ MYCELIUM_URL: mycelium.url })
})

afterEach(async () => {
  await studio?.close()
  await mycelium.close()
})

it('imports from the empty library, once the person allows it in Mycelium', async () => {
  const page = await studio.open('/artefacts')
  await page.getByRole('link', { name: 'Import from Mycelium' }).click()
  const link = page.getByRole('link', { name: 'Open Mycelium' })
  await link.waitFor()
  expect(await link.getAttribute('href')).toContain('/approve?code=')
  mycelium.isAllowed = true

  await page.getByRole('button', { name: 'Import', exact: true }).waitFor()
  await page.getByText('Public links keep their address.').waitFor()
  await page.getByRole('list', { name: 'Cannot be imported' }).getByText('The file is damaged').waitFor()
  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Download Old sketch.excalidraw' }).click()
  expect((await download).suggestedFilename()).toBe('Old sketch.excalidraw')

  await page.getByRole('button', { name: 'Import', exact: true }).click()
  await page.getByRole('link', { name: 'Open artefacts' }).click()
  await page
    .getByRole('main')
    .getByRole('link', { name: /Tide table/ })
    .waitFor()
  expect(studio.problems).toEqual([])
})

it('starts in Settings, fits both sizes, and can be left', async () => {
  mycelium.isAllowed = true

  for (const viewport of [DESKTOP, PHONE]) {
    const page = await studio.open('/settings', viewport)
    await page.getByRole('main').getByRole('link', { name: 'Import' }).click()
    await page.getByRole('list', { name: 'Cannot be imported' }).waitFor()
    expect(await sidewaysOverflow(page)).toBe(0)
    await page.getByRole('button', { name: 'Cancel' }).click()
    await page.getByRole('main').getByText('Public addresses').waitFor()
    await page.close()
  }

  expect(mycelium.freezes).toEqual([])
})

it('says why the import failed, and tries again', async () => {
  mycelium.isFailing = true
  mycelium.isAllowed = true
  const page = await studio.open('/import')
  await page.getByRole('alert').getByText('Mycelium answered with an error').waitFor()

  mycelium.isFailing = false
  await page.getByRole('button', { name: 'Try again' }).click()

  await page.getByRole('button', { name: 'Import', exact: true }).waitFor()
})
