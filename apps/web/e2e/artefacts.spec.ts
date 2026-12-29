import { ArtefactsService } from '@artefacts/server/artefacts/artefacts.service'
import type { Agent } from '@artefacts/server/auth/actor'
import { PagesService } from '@artefacts/server/pages/pages.service'
import type { Page } from 'playwright-core'
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'

import { fillHarbour, type Harbour } from './harbour'
import { DESKTOP, openStudio, PHONE, sidewaysOverflow, type Studio } from './harness'

type Item = { id: string; type: string; name?: string; text?: string; html?: string }

const HTML = '<!doctype html><title>Tides</title><h1>High tide at 06:40</h1>'
const SCENE = {
  duration: 4000,
  layers: [{ id: 'l1', name: 'Boat', shape: 'rect', x: 0, y: 0, w: 80, h: 80, keyframes: [{ t: 0, x: 0 }] }],
}
const SYSTEM = {
  colors: [{ token: 'accent', name: 'Sea', value: '#8fd3e8' }],
  components: [{ name: 'Save button', html: '<button>Save</button>' }],
}
const BOARD = {
  title: 'Deliveries',
  panels: [
    { id: 1, type: 'stat', title: 'Waiting', targets: [{ expr: 'waiting' }] },
    { id: 2, type: 'gauge', title: 'Pressure' },
  ],
}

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

async function make(kind: string, title: string, content?: string | object): Promise<string> {
  const answer = await studio.sam
    .post('/api/artefacts', {
      kind,
      title,
      collectionId: harbour.harbour,
      content: typeof content === 'object' ? JSON.stringify(content) : content,
    })
    .expect(201)

  return (answer.body as { id: string }).id
}

async function latest(id: string): Promise<{ version: number; text: string }> {
  const { body } = await studio.sam.get(`/api/artefacts/${id}`)
  const { latestVersion: version } = body as { latestVersion: number }
  const answer = await studio.sam
    .get(`/api/artefacts/${id}/versions/${version}/content`)
    .buffer()
    .parse((response, done) => {
      const parts: Buffer[] = []
      response.on('data', (part: Buffer) => parts.push(part))
      response.on('end', () => done(null, Buffer.concat(parts).toString()))
    })

  return { version, text: answer.body as string }
}

const textOf = (id: string) => latest(id).then(({ text }) => text)
const jsonOf = (id: string) => textOf(id).then((text) => JSON.parse(text) as unknown)
const itemsIn = async (id: string) => ((await jsonOf(id)) as { pages: { items: Item[] }[] }).pages[0]!.items

const save = (id: string, base: number, content: string) =>
  studio.sam
    .post(`/api/artefacts/${id}/versions?base=${base}`)
    .type('application/octet-stream')
    .send(content)
    .expect(201)

async function captain(): Promise<Agent> {
  const web = { access: 'group', name: 'Web', groupId: harbour.work }
  const { body } = await studio.sam.post('/api/connections', web).expect(201)

  return {
    kind: 'agent',
    ownerId: studio.sam.ownerId,
    name: 'Release captain',
    connectionId: (body as { id: string }).id,
    reader: { kind: 'group', id: harbour.work },
    chatId: 'chat-1',
  }
}

async function suggest(id: string, content: string, note: string): Promise<void> {
  await studio.sam.put(`/api/access/artefact/${id}/group/${harbour.work}`, { level: 'suggest' }).expect(200)
  const { version } = await latest(id)
  await studio.app.app
    .get(ArtefactsService)
    .save(await captain(), id, Buffer.from(content), { base: version, note })
}

it('saves the source of a Markdown document by itself, and shows it as text', async () => {
  const id = await make('markdown', 'Notes', '# Tides')
  const page = await studio.open(`/artefacts/${id}`)
  await page.getByRole('heading', { name: 'Tides' }).waitFor()

  await page.getByRole('button', { name: 'Source' }).click()
  await page.getByRole('textbox', { name: 'Source' }).fill('# High tide')

  await expect.poll(() => textOf(id)).toBe('# High tide')
  await page.getByRole('button', { name: 'Preview' }).click()
  await page.getByRole('heading', { name: 'High tide' }).waitFor()
  expect(studio.problems).toEqual([])
})

it('shows a web page in a frame of its own', async () => {
  const page = await studio.open(`/artefacts/${await make('page', 'Tide times', HTML)}`)

  await page.frameLocator('iframe').getByRole('heading', { name: 'High tide at 06:40' }).waitFor()
  expect(studio.problems).toEqual([])
})

it('formats a document, and saves its blocks', async () => {
  const id = await make('doc', 'Letter')
  const page = await studio.open(`/artefacts/${id}`)
  await page.getByRole('textbox', { name: 'Document text' }).click()

  await page.keyboard.type('# Hello\nDear Alex\n- One\nTwo\n\nBye')
  await page.getByText('Dear Alex').dblclick({ position: { x: 8, y: 8 } })
  await page.getByRole('button', { name: 'Bold' }).click()

  await expect
    .poll(() => jsonOf(id))
    .toEqual({
      blocks: [
        { type: 'heading1', spans: [{ text: 'Hello' }] },
        { type: 'paragraph', spans: [{ text: 'Dear', bold: true }, { text: ' Alex' }] },
        { type: 'bullet', spans: [{ text: 'One' }] },
        { type: 'bullet', spans: [{ text: 'Two' }] },
        { type: 'paragraph', spans: [{ text: 'Bye' }] },
      ],
    })
  expect(studio.problems).toEqual([])
})

it('adds, moves and presents slides', async () => {
  const id = await make('slides', 'Launch')
  const page = await studio.open(`/artefacts/${id}`)

  await page.getByRole('button', { name: 'New slide' }).click()
  await page.getByRole('textbox', { name: 'Slide title' }).fill('What changed')
  await page.getByRole('textbox', { name: 'Speaker notes' }).fill('Slowly')
  await page.getByRole('button', { name: 'More for slide 2' }).click()
  await page.getByRole('menuitem', { name: 'Move up' }).click()

  await expect
    .poll(() => jsonOf(id))
    .toMatchObject({ slides: [{ title: 'What changed', notes: 'Slowly' }, { title: 'Launch' }] })

  await page.getByRole('button', { name: 'More for this artefact' }).click()
  await page.getByRole('menuitem', { name: 'Present' }).click()
  const stage = page.getByRole('dialog')
  await stage.getByRole('button', { name: 'Notes' }).click()
  await stage.getByText('Slowly').waitFor()
  await page.keyboard.press('ArrowRight')
  await stage.getByText('2 of 2').waitFor()
  await page.keyboard.press('Escape')
  await stage.waitFor({ state: 'detached' })
  expect(studio.problems).toEqual([])
})

it('sets a keyframe at the time shown', async () => {
  const id = await make('motion', 'Arrival', SCENE)
  const page = await studio.open(`/artefacts/${id}`)

  await page.getByRole('slider', { name: 'Time' }).fill('2000')
  await page.getByRole('button', { name: 'Add keyframe' }).click()

  await page.getByRole('button', { name: 'Boat, keyframe at 0:02.00' }).waitFor()
  await expect
    .poll(() => jsonOf(id))
    .toMatchObject({ layers: [{ keyframes: [{ t: 0 }, { t: 2000, x: 0, w: 80 }] }] })
  expect(studio.problems).toEqual([])
})

it('keeps a dashboard panel it cannot draw, and says when there is no data source', async () => {
  const page = await studio.open(`/artefacts/${await make('dashboard', 'Deliveries', BOARD)}`)

  await page.getByRole('region', { name: 'Waiting' }).getByRole('alert').waitFor()
  await page.getByText('A gauge panel cannot be shown here.').waitFor()
  await page.getByRole('button', { name: 'JSON' }).click()
  await page.getByRole('dialog').getByText('"type": "gauge"').waitFor()
})

it('shows a design system and the designs that use it', async () => {
  const id = await make('design_system', 'Harbour style', SYSTEM)
  await studio.sam.patch(`/api/artefacts/${harbour.screens}`, { designSystemId: id }).expect(200)
  const page = await studio.open(`/artefacts/${id}`)

  await page.getByText('Sea', { exact: true }).waitFor()
  await page.frameLocator('iframe[title="Save button"]').getByRole('button', { name: 'Save' }).waitFor()
  await page.getByRole('main').getByRole('link', { name: 'Webhook retry screens' }).click()
  await page.getByRole('toolbar', { name: 'Canvas tools' }).waitFor()
  expect(studio.problems.filter((problem) => !problem.includes('about:srcdoc'))).toEqual([])
})

it('draws, and shows the drawing in another window', async () => {
  const id = await make('drawing', 'Sketch')
  const [first, second] = await Promise.all([
    studio.open(`/artefacts/${id}`),
    studio.open(`/artefacts/${id}`),
  ])
  const canvas = first.locator('canvas.interactive')
  await canvas.waitFor({ timeout: 10_000 })
  await second.locator('canvas.interactive').waitFor({ timeout: 10_000 })

  await first.getByTitle('Rectangle').click()
  await canvas.hover({ position: { x: 300, y: 250 } })
  await first.mouse.down()
  await canvas.hover({ position: { x: 480, y: 380 } })
  await first.mouse.up()

  await expect.poll(() => jsonOf(id)).toMatchObject({ elements: [{ type: 'rectangle' }] })
  expect(studio.problems.filter((problem) => !problem.includes('unload'))).toEqual([])
})

it('compiles a Typst document, and names the line that fails', async () => {
  const id = await make('typst', 'Quote', '= Quote')
  const page = await studio.open(`/artefacts/${id}`)
  await page.getByRole('img', { name: 'Page 1' }).waitFor({ timeout: 10_000 })

  await page.getByRole('textbox', { name: 'Typst source' }).fill('= Quote\n#nothing')

  await page.getByRole('button', { name: 'Line 2' }).waitFor({ timeout: 10_000 })
  expect(studio.problems).toEqual([])
})

async function centreOf(page: Page) {
  const box = await page.getByRole('region', { name: 'Canvas' }).boundingBox()

  return { x: box!.x + box!.width / 2, y: box!.y + box!.height - 130 }
}

it('keeps what two windows change in one design at the same time', async () => {
  const id = await make('design', 'Shared design')
  const [first, second] = await Promise.all([
    studio.open(`/artefacts/${id}`),
    studio.open(`/artefacts/${id}`),
  ])

  for (const [page, tool] of [
    [first, 'Rectangle'],
    [second, 'Ellipse'],
  ] as const) {
    const { x, y } = await centreOf(page)
    await page.getByRole('button', { name: tool }).click()
    await page.mouse.move(x, y - 150)
    await page.mouse.down()
    await page.mouse.move(x + 90, y - 60, { steps: 4 })
    await page.mouse.up()
  }

  await expect
    .poll(async () => (await itemsIn(id)).map(({ type }) => type).toSorted())
    .toEqual(['ellipse', 'rect'])
  await first.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(async () => (await itemsIn(id)).map(({ type }) => type)).toEqual(['ellipse'])
  expect(studio.problems).toEqual([])
})

it('puts a comment on an artboard, and takes a reply and a tick', async () => {
  const page = await studio.open(`/artefacts/${harbour.screens}`)
  await page.getByText('2. Retry now').waitFor()

  await page.getByRole('button', { name: 'Comment', exact: true }).click()
  const { x, y } = await centreOf(page)
  await page.mouse.click(x + 150, y - 260)
  await page.getByRole('textbox', { name: 'Comment' }).fill('Say when the next try happens.')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Comment 1: Say when the next try happens.' }).waitFor()

  await page.getByRole('textbox', { name: 'Reply' }).fill('Added.')
  await page.keyboard.press('Enter')
  await page.getByRole('listitem').getByText('Added.').waitFor()

  const comments = () => studio.sam.get(`/api/comments/artefact/${harbour.screens}`)
  await expect
    .poll(async () => (await comments()).body)
    .toMatchObject([
      { body: 'Say when the next try happens.', anchor: { page: 'p1', item: 'a2' } },
      { body: 'Added.' },
    ])

  await page.getByRole('button', { name: 'Resolve' }).click()
  await page.getByRole('button', { name: 'Show 1 resolved' }).waitFor()
  expect(studio.problems).toEqual([])
})

it('brings an earlier version back from the history', async () => {
  const id = await make('markdown', 'Plan', 'First plan')
  await save(id, 1, 'Second plan')
  const page = await studio.open(`/artefacts/${id}`)
  await page.getByText('Second plan').waitFor()

  await page.getByRole('button', { name: 'History' }).click()
  await page.getByRole('region', { name: 'History' }).getByRole('button', { name: 'Created by you' }).click()
  await page.getByText('First plan').waitFor()
  await page.getByRole('button', { name: 'Restore this version' }).click()

  await expect.poll(() => latest(id)).toEqual({ version: 3, text: 'First plan' })
  expect(studio.problems).toEqual([])
})

it('puts a suggested design beside the current one, and accepts it', async () => {
  const items = await itemsIn(harbour.screens)
  const changed = items.map((item) =>
    item.id === 'a2' ? { ...item, html: '<!doctype html><button>Try again now</button>' } : item,
  )
  const page = await studio.open(`/artefacts/${harbour.screens}`)
  await suggest(
    harbour.screens,
    JSON.stringify({ pages: [{ id: 'p1', name: 'Page 1', items: changed }] }),
    'You asked for a clearer button.',
  )

  await page.getByText('You asked for a clearer button.').waitFor()
  await page.getByText('2. Retry now, suggested').waitFor()
  expect(await page.getByText('1. Failed deliveries').count()).toBe(0)
  await page.getByRole('button', { name: 'Accept' }).click()

  await page.getByRole('toolbar', { name: 'Canvas tools' }).waitFor()
  await expect
    .poll(async () => (await itemsIn(harbour.screens)).find(({ id }) => id === 'a2')?.html)
    .toContain('Try again now')
  expect(studio.problems).toEqual([])
})

it('shows a change an agent suggests inside the page, and leaves it out when declined', async () => {
  const { harbour: collection, work, architecture } = harbour
  await studio.sam.put(`/api/access/collection/${collection}/group/${work}`, { level: 'suggest' }).expect(200)
  const page = await studio.open(`/pages/${architecture}`)
  await page.getByRole('textbox', { name: 'Page text' }).waitFor()
  const { body } = await studio.sam.get(`/api/pages/${architecture}`).expect(200)
  const now = body as { body: string; version: number }
  await studio.app.app.get(PagesService).write(await captain(), architecture, {
    base: now.version,
    body: now.body.replace('16 seconds', '30 seconds'),
    reason: 'The last wait is longer now.',
  })

  await page.getByText('The last wait is longer now.').waitFor()
  await page.locator('.added', { hasText: '30' }).waitFor()
  await page.getByRole('button', { name: 'Decline' }).click()

  await page.getByRole('textbox', { name: 'Page text' }).waitFor()
  await page.getByText('16 seconds').waitFor()
  expect(studio.problems).toEqual([])
})

it('asks what to keep when a document changed in the meantime', async () => {
  const id = await make('markdown', 'Contested', 'Ours')
  const page = await studio.open(`/artefacts/${id}`)
  await page.getByRole('button', { name: 'Source' }).click()
  const source = page.getByRole('textbox', { name: 'Source' })
  await source.waitFor()
  await page.route('**/versions?base=1', async (route) => {
    await save(id, 1, 'Theirs')
    await route.continue()
  })

  await source.fill('Ours, longer')
  await page.getByText('This changed while you were editing').waitFor()
  await page.getByRole('button', { name: 'Save mine as a copy' }).waitFor()
  await page.getByRole('button', { name: 'Save mine', exact: true }).click()

  await expect.poll(() => latest(id)).toEqual({ version: 3, text: 'Ours, longer' })
})

it('takes a comment on a page', async () => {
  const page = await studio.open(`/pages/${harbour.releasing}`)
  await page.getByRole('button', { name: 'Comments' }).click()
  await page.getByRole('textbox', { name: 'Comment' }).fill('Who tags on a Monday?')
  await page.keyboard.press('Enter')

  await page.getByRole('listitem').getByText('Who tags on a Monday?').waitFor()
  await page.getByRole('textbox', { name: 'Reply' }).waitFor()
  expect(studio.problems).toEqual([])
})

it.each([
  ['a phone', PHONE],
  ['a desktop', DESKTOP],
])('fits every kind on %s', async (_, viewport) => {
  const kinds: [string, (string | object)?][] = [
    ['markdown', `# Long\n\n${'word'.repeat(80)}`],
    ['page', HTML],
    ['doc'],
    ['slides'],
    ['motion', SCENE],
    ['dashboard', BOARD],
    ['design_system', SYSTEM],
    ['design'],
  ]

  for (const [kind, content] of kinds) {
    const page = await studio.open(`/artefacts/${await make(kind, `A ${kind}`, content)}`, viewport)
    await page.getByRole('main').waitFor()
    expect(await sidewaysOverflow(page), kind).toBe(0)
    await page.close()
  }
})
