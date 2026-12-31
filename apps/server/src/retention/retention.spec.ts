import { createHash } from 'node:crypto'

import request from 'supertest'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { ArtefactsService } from '../artefacts/artefacts.service.js'
import { FilesRepository } from '../artefacts/files.repository.js'
import type { Agent } from '../auth/actor.js'
import { createTestApp, type TestApp, type TestPerson } from '../testing/test-app.js'
import { TestMycelium, TOKEN } from '../testing/test-mycelium.js'
import { RetentionService } from './retention.service.js'

const DAY = 86_400
const HOUR = 3600
const A_MILLISECOND = 0.001
const SESSION = 30 * DAY

let test: TestApp
let sam: TestPerson
let name = ''
let work = ''
let people = 0

beforeAll(async () => {
  test = await createTestApp()
})
beforeEach(async () => {
  name = `sam-${(people += 1)}`
  sam = await test.person(name)
  work = (await sam.post('/api/groups', { name: 'Work' }).expect(201)).body.id
})
afterAll(() => test.close())

const sha256Of = (content: string) => createHash('sha256').update(content).digest('hex')
const files = () => test.app.get(FilesRepository)
const cleanUp = () => test.app.get(RetentionService).cleanUp()

async function advance(seconds: number): Promise<void> {
  test.clock.advance(seconds)

  if (seconds >= SESSION) {
    sam = await test.person(name)
  }
}

async function markdown(content: string): Promise<string> {
  const created = await sam
    .post('/api/artefacts', { kind: 'markdown', title: 'Tide table', content })
    .expect(201)

  return created.body.id
}

async function typst(content: string): Promise<string> {
  const created = await sam.post('/api/artefacts', { kind: 'typst', title: 'Invoice', content }).expect(201)

  return created.body.id
}

async function design(...items: object[]): Promise<string> {
  const content = JSON.stringify({ pages: [{ id: 'p1', items }] })
  const created = await sam.post('/api/artefacts', { kind: 'design', title: 'Screens', content }).expect(201)

  return created.body.id
}

const artboard = (html: string, x = 0) => ({
  id: 'a1',
  type: 'artboard',
  name: 'a1',
  x,
  y: 0,
  w: 360,
  h: 800,
  html,
})
const designOf = (html: string, x = 0) =>
  JSON.stringify({ pages: [{ id: 'p1', items: [artboard(html, x)] }] })

async function addVersion(id: string, content: string): Promise<void> {
  const { latestVersion } = (await sam.get(`/api/artefacts/${id}`).expect(200)).body
  const path = `/api/artefacts/${id}/versions?base=${latestVersion}`

  await sam.post(path).type('application/octet-stream').send(content).expect(201)
}

async function page(title = 'Releasing', body = 'One'): Promise<string> {
  const harbour = (await sam.post('/api/collections', { name: 'harbour' }).expect(201)).body.id
  const created = await sam.post('/api/pages', { collectionId: harbour, title, body }).expect(201)

  return created.body.id
}

const retitle = (id: string, title: string) => sam.patch(`/api/pages/${id}`, { title }).expect(200)

const versionsOf = async (path: string): Promise<number[]> => {
  const listed = await sam.get(`${path}/versions`).expect(200)

  return listed.body.map((each: { version: number }) => each.version)
}

const olderOf = async (path: string, rule?: string) =>
  (await sam.get(`${path}/versions-to-keep/older${rule ? `?rule=${rule}` : ''}`).expect(200)).body

const setOwn = (path: string, rule: string | null, confirmed = false) =>
  sam.put(`${path}/versions-to-keep`, { rule, confirmed })
const setGeneral = (rule: string, confirmed = false) =>
  sam.put('/api/settings/versions-to-keep', { rule, confirmed })

async function history(): Promise<string> {
  const id = await markdown('0')

  for (let each = 1; each < 21; each += 1) {
    await advance(DAY)
    await addVersion(id, `${each}`)
  }

  return id
}

async function totalVersions(): Promise<number> {
  const artefacts = (await sam.get('/api/artefacts').expect(200)).body as { id: string }[]
  const pages = (await sam.get('/api/pages').expect(200)).body as { id: string }[]
  let total = 0

  for (const { id } of artefacts) {
    total += (await versionsOf(`/api/artefacts/${id}`)).length
  }

  for (const { id } of pages) {
    total += (await versionsOf(`/api/pages/${id}`)).length
  }

  return total
}

async function suggest(id: string, content: string, base: number): Promise<void> {
  const captain: Agent = {
    kind: 'agent',
    ownerId: sam.ownerId,
    name: 'Release captain',
    connectionId: (await sam.post('/api/connections', { access: 'group', name: 'Web', groupId: work })).body
      .id,
    reader: { kind: 'group', id: work },
    chatId: 'chat-1',
  }

  await sam.put(`/api/access/artefact/${id}/group/${work}`, { level: 'suggest' }).expect(200)
  await test.app.get(ArtefactsService).save(captain, id, Buffer.from(content), { base, note: null })
}

describe('a rule in days', () => {
  it.each([
    ['days_3', 3],
    ['days_7', 7],
    ['days_30', 30],
  ] as const)('keeps a version exactly %s old, and deletes one a millisecond older', async (rule, days) => {
    const exact = await markdown('One')
    await advance(days * DAY)
    await addVersion(exact, 'Two')

    expect(await olderOf(`/api/artefacts/${exact}`, rule)).toEqual({ versions: 0, items: 0 })

    const older = await markdown('Three')
    await advance(days * DAY + A_MILLISECOND)
    await addVersion(older, 'Four')

    expect(await olderOf(`/api/artefacts/${older}`, rule)).toEqual({ versions: 1, items: 1 })
  })

  it('keeps the current version although it is older than the rule', async () => {
    const id = await markdown('One')
    await advance(10 * DAY)

    expect(await olderOf(`/api/artefacts/${id}`, 'days_3')).toEqual({ versions: 0, items: 0 })

    await setOwn(`/api/artefacts/${id}`, 'days_3', true).expect(204)
    await cleanUp()

    expect(await versionsOf(`/api/artefacts/${id}`)).toEqual([1])
  })

  it('deletes the older versions of a page once the rule is set', async () => {
    const id = await page('One')
    await advance(20 * 60)
    await retitle(id, 'Two')
    await advance(20 * 60)
    await retitle(id, 'Three')

    expect(await olderOf(`/api/pages/${id}`, 'all')).toEqual({ versions: 0, items: 0 })

    await advance(4 * DAY)

    expect(await olderOf(`/api/pages/${id}`, 'days_3')).toEqual({ versions: 2, items: 1 })

    await setOwn(`/api/pages/${id}`, 'days_3', true).expect(204)
    await cleanUp()

    expect(await versionsOf(`/api/pages/${id}`)).toEqual([3])
  })
})

describe('a rule in newest versions', () => {
  it('keeps exactly the newest 20, the current one included', async () => {
    const exact = await markdown('0')

    for (let each = 1; each < 20; each += 1) {
      await addVersion(exact, `${each}`)
    }

    expect(await olderOf(`/api/artefacts/${exact}`, 'newest_20')).toEqual({ versions: 0, items: 0 })

    const older = await markdown('0')

    for (let each = 1; each < 22; each += 1) {
      await addVersion(older, `${each}`)
    }

    expect(await olderOf(`/api/artefacts/${older}`, 'newest_20')).toEqual({ versions: 2, items: 1 })

    await setOwn(`/api/artefacts/${older}`, 'newest_20', true).expect(204)
    await cleanUp()

    const left = await versionsOf(`/api/artefacts/${older}`)

    expect(left).toHaveLength(20)
    expect(left).not.toContain(1)
    expect(left).not.toContain(2)
  })

  it('keeps exactly the newest 50', async () => {
    const id = await markdown('0')

    for (let each = 1; each < 51; each += 1) {
      await addVersion(id, `${each}`)
    }

    expect(await olderOf(`/api/artefacts/${id}`, 'newest_50')).toEqual({ versions: 1, items: 1 })
  })

  it('keeps the newest 20 versions of a page too', async () => {
    const id = await page('One')

    for (let each = 2; each < 23; each += 1) {
      await advance(20 * 60)
      await retitle(id, `${each}`)
    }

    expect(await olderOf(`/api/pages/${id}`, 'newest_20')).toEqual({ versions: 2, items: 1 })
  })
})

it('deletes nothing under all, whatever the versions', async () => {
  const id = await markdown('One')
  await advance(DAY)
  await addVersion(id, 'Two')
  await advance(DAY)
  await addVersion(id, 'Three')
  await advance(10 * DAY)

  expect(await olderOf(`/api/artefacts/${id}`, 'all')).toEqual({ versions: 0, items: 0 })

  await setOwn(`/api/artefacts/${id}`, 'days_3', true).expect(204)
  await cleanUp()

  expect(await versionsOf(`/api/artefacts/${id}`)).toEqual([3])

  await setOwn(`/api/artefacts/${id}`, 'all').expect(204)
  await cleanUp()

  expect(await versionsOf(`/api/artefacts/${id}`)).toEqual([3])
})

it('keeps the version a comment was written on, resolved or not', async () => {
  const id = await markdown('One')
  await sam.post(`/api/comments/artefact/${id}`, { body: 'Larger.' }).expect(201)
  const settled = (await sam.post(`/api/comments/artefact/${id}`, { body: 'Done.' }).expect(201)).body
  await sam.patch(`/api/comments/artefact/${id}/${settled.id}`, { resolved: true }).expect(200)

  await advance(DAY)
  await addVersion(id, 'Two')
  await advance(DAY)
  await addVersion(id, 'Three')

  expect(await olderOf(`/api/artefacts/${id}`, 'days_3')).toEqual({ versions: 0, items: 0 })

  await setOwn(`/api/artefacts/${id}`, 'days_3', true).expect(204)
  await advance(3 * DAY)
  await cleanUp()

  expect(await versionsOf(`/api/artefacts/${id}`)).toEqual([3, 1])
})

it('keeps the page version a comment was written on, also when that version was edited after it', async () => {
  const id = await page('One')
  await advance(20 * 60)
  await retitle(id, 'Two')
  await advance(60)
  await sam.post(`/api/comments/page/${id}`, { body: 'Shorter.' }).expect(201)
  await advance(60)
  await retitle(id, 'Two again')
  await advance(20 * 60)
  await retitle(id, 'Three')
  await advance(10 * DAY)

  expect(await versionsOf(`/api/pages/${id}`)).toEqual([3, 2, 1])

  await setOwn(`/api/pages/${id}`, 'days_3', true).expect(204)
  await cleanUp()

  expect(await versionsOf(`/api/pages/${id}`)).toEqual([3, 2])
})

it('keeps the version an open suggestion started from, which can then be accepted', async () => {
  const id = await design(artboard('<h1>Now</h1>'))
  await advance(DAY)
  await addVersion(id, designOf('<h1>Next</h1>'))
  await suggest(id, designOf('<h1>Mine</h1>'), 2)

  const [suggestion] = (await sam.get(`/api/suggestions/artefact/${id}`).expect(200)).body

  await setOwn(`/api/artefacts/${id}`, 'days_3', true).expect(204)
  await advance(10 * DAY)
  await cleanUp()

  expect(await versionsOf(`/api/artefacts/${id}`)).toEqual([2])
  expect(suggestion.baseVersion).toBe(2)

  await sam.post(`/api/suggestions/${suggestion.id}/decision`, { decision: 'accept' }).expect(204)

  expect(await versionsOf(`/api/artefacts/${id}`)).toEqual([3, 2])
  expect((await sam.get(`/api/artefacts/${id}/versions/3/artboards/a1`).expect(200)).text).toBe(
    '<h1>Mine</h1>',
  )
})

describe('setting a rule', () => {
  it('asks before it deletes older versions, and says how many', async () => {
    const id = await markdown('One')
    await advance(DAY)
    await addVersion(id, 'Two')
    await advance(DAY)
    await addVersion(id, 'Three')
    await advance(10 * DAY)

    const counted = await olderOf(`/api/artefacts/${id}`, 'days_3')
    const refused = await setOwn(`/api/artefacts/${id}`, 'days_3').expect(409)

    expect(counted).toEqual({ versions: 2, items: 1 })
    expect(refused.body.code).toBe('versions_would_be_deleted')
    expect(refused.body.message).toContain('2 older versions')
    expect(await versionsOf(`/api/artefacts/${id}`)).toEqual([3, 2, 1])

    await setOwn(`/api/artefacts/${id}`, 'days_3', true).expect(204)
    await cleanUp()

    expect(await versionsOf(`/api/artefacts/${id}`)).toEqual([3])
  })

  it('deletes as many versions as it counted, for both kinds at once', async () => {
    const artefact = await markdown('One')
    await advance(DAY)
    await addVersion(artefact, 'Two')

    const skeleton = await page('One')
    await advance(20 * 60)
    await retitle(skeleton, 'Two')
    await advance(10 * DAY)

    const counted = await olderOf('/api/settings', 'days_3')

    expect(counted).toEqual({ versions: 2, items: 2 })
    expect(await totalVersions()).toBe(4)

    await setGeneral('days_3', true).expect(204)
    await cleanUp()

    expect(await totalVersions()).toBe(4 - counted.versions)
  })

  it('follows the general rule for an item without one of its own', async () => {
    await setGeneral('days_3').expect(204)

    const artefact = await markdown('One')
    await advance(DAY)
    await addVersion(artefact, 'Two')
    await advance(10 * DAY)

    expect(await olderOf(`/api/artefacts/${artefact}`)).toEqual({ versions: 1, items: 1 })
    expect(await olderOf('/api/settings')).toEqual({ versions: 1, items: 1 })
  })

  it.each([
    ['days_3', 'days_7'],
    ['days_3', 'days_30'],
    ['days_7', 'days_30'],
    ['newest_20', 'newest_50'],
    ['days_3', 'all'],
    ['newest_20', 'all'],
  ])('needs no confirmation for the looser %s to %s', async (current, next) => {
    await setGeneral(current).expect(204)
    await history()

    await setGeneral(next).expect(204)
  })

  it.each([
    ['days_30', 'days_3'],
    ['newest_50', 'newest_20'],
    ['days_3', 'newest_20'],
    ['newest_20', 'days_3'],
  ])('asks before the stricter or other %s to %s', async (current, next) => {
    await setGeneral(current).expect(204)
    await history()

    expect((await olderOf('/api/settings', next)).versions).toBeGreaterThan(0)

    const refused = await setGeneral(next).expect(409)

    expect(refused.body.code).toBe('versions_would_be_deleted')
  })

  it('leaves the versions of an item that keeps all of them', async () => {
    const strict = await markdown('One')
    await advance(DAY)
    await addVersion(strict, 'Two')

    const loose = await markdown('Three')
    await advance(DAY)
    await addVersion(loose, 'Four')
    await setOwn(`/api/artefacts/${loose}`, 'all').expect(204)
    await advance(10 * DAY)

    expect(await olderOf('/api/settings', 'days_3')).toEqual({ versions: 1, items: 1 })

    await setGeneral('days_3', true).expect(204)
    await cleanUp()

    expect(await versionsOf(`/api/artefacts/${strict}`)).toEqual([2])
    expect(await versionsOf(`/api/artefacts/${loose}`)).toEqual([2, 1])
  })

  it('keeps the versions of an item with its own strict rule under a general all', async () => {
    const strict = await markdown('One')
    await advance(DAY)
    await addVersion(strict, 'Two')

    const general = await markdown('Three')
    await advance(DAY)
    await addVersion(general, 'Four')
    await advance(10 * DAY)

    const refused = await setOwn(`/api/artefacts/${strict}`, 'days_3').expect(409)

    expect(refused.body.code).toBe('versions_would_be_deleted')

    await setOwn(`/api/artefacts/${strict}`, 'days_3', true).expect(204)
    await cleanUp()

    expect(await versionsOf(`/api/artefacts/${strict}`)).toEqual([2])
    expect(await versionsOf(`/api/artefacts/${general}`)).toEqual([2, 1])
  })

  it('answers with the rule that holds for a person and for an item', async () => {
    const artefact = await markdown('One')
    const skeleton = await page('One')

    expect((await sam.get('/api/settings').expect(200)).body.versionsToKeep).toBe('all')
    expect((await sam.get(`/api/artefacts/${artefact}`).expect(200)).body.versionsToKeep).toBeNull()
    expect((await sam.get(`/api/pages/${skeleton}`).expect(200)).body.versionsToKeep).toBeNull()

    await setGeneral('days_7').expect(204)
    await setOwn(`/api/artefacts/${artefact}`, 'newest_20').expect(204)

    expect((await sam.get('/api/settings').expect(200)).body.versionsToKeep).toBe('days_7')
    expect((await sam.get(`/api/artefacts/${artefact}`).expect(200)).body.versionsToKeep).toBe('newest_20')
    expect((await sam.get(`/api/pages/${skeleton}`).expect(200)).body.versionsToKeep).toBeNull()

    await setOwn(`/api/artefacts/${artefact}`, null).expect(204)

    expect((await sam.get(`/api/artefacts/${artefact}`).expect(200)).body.versionsToKeep).toBeNull()
  })
})

describe('files of deleted versions', () => {
  it('keeps a file until an hour has passed, then removes the one only deleted versions used', async () => {
    const id = await markdown('Oldest tide')
    await advance(DAY)
    await addVersion(id, 'Latest tide')
    await advance(10 * DAY)

    await setOwn(`/api/artefacts/${id}`, 'days_3', true).expect(204)
    await cleanUp()

    expect(await files().has(sha256Of('Oldest tide'))).toBe(true)

    await advance(HOUR)
    await cleanUp()

    expect(await files().has(sha256Of('Oldest tide'))).toBe(false)
    expect(await files().has(sha256Of('Latest tide'))).toBe(true)
  })

  it('keeps a file another artefact, or a version that is left, uses', async () => {
    const shared = await markdown('Shared tide')
    await markdown('Shared tide')
    await advance(DAY)
    await addVersion(shared, 'Mine tide')

    const again = await markdown('Shared tide')
    await advance(DAY)
    await addVersion(again, 'Other tide')
    await advance(DAY)
    await addVersion(again, 'Shared tide')
    await advance(10 * DAY)

    await setOwn(`/api/artefacts/${shared}`, 'days_3', true).expect(204)
    await setOwn(`/api/artefacts/${again}`, 'days_3', true).expect(204)
    await cleanUp()
    await advance(HOUR)
    await cleanUp()

    expect(await files().has(sha256Of('Shared tide'))).toBe(true)
    expect((await sam.get(`/api/artefacts/${again}/versions/3/content`).expect(200)).text).toBe('Shared tide')
  })

  it('keeps a file a thumbnail uses', async () => {
    const id = await markdown('Thumbnail tide')
    await advance(DAY)
    await addVersion(id, 'Thumbnail now')

    await test.db
      .updateTable('artefactVersions')
      .set({ thumbnailSha256: sha256Of('Thumbnail tide') })
      .where('artefactId', '=', id)
      .where('version', '=', 2)
      .execute()

    await advance(10 * DAY)
    await setOwn(`/api/artefacts/${id}`, 'days_3', true).expect(204)
    await cleanUp()
    await advance(HOUR)
    await cleanUp()

    expect(await files().has(sha256Of('Thumbnail tide'))).toBe(true)
  })

  it('keeps a file a render uses', async () => {
    const id = await markdown('Render tide')
    await advance(DAY)
    await addVersion(id, 'Render now')

    await test.db
      .insertInto('artboardRenders')
      .values({ artefactId: id, version: 2, artboard: 'a1', sha256: sha256Of('Render tide') })
      .execute()

    await advance(10 * DAY)
    await setOwn(`/api/artefacts/${id}`, 'days_3', true).expect(204)
    await cleanUp()
    await advance(HOUR)
    await cleanUp()

    expect(await files().has(sha256Of('Render tide'))).toBe(true)
  })

  it('keeps a file a suggestion uses', async () => {
    const id = await markdown('Suggested tide')
    await advance(DAY)
    await addVersion(id, 'Suggested now')
    await suggest(id, 'Suggested tide', 2)
    await advance(10 * DAY)

    await setOwn(`/api/artefacts/${id}`, 'days_3', true).expect(204)
    await cleanUp()
    await advance(HOUR)
    await cleanUp()

    expect(await files().has(sha256Of('Suggested tide'))).toBe(true)
  })

  it('keeps an artboard a deleted and a kept version share, so the design still opens', async () => {
    const id = await design(artboard('<p>Same</p>'))
    await advance(DAY)
    await addVersion(id, designOf('<p>Same</p>', 80))
    await advance(10 * DAY)

    await setOwn(`/api/artefacts/${id}`, 'days_3', true).expect(204)
    await cleanUp()
    await advance(HOUR)
    await cleanUp()

    expect(await files().has(sha256Of('<p>Same</p>'))).toBe(true)
    expect((await sam.get(`/api/artefacts/${id}/versions/2/content`).expect(200)).text).toContain(
      '<p>Same</p>',
    )
  })

  it('removes an artboard only deleted versions used', async () => {
    const id = await design(artboard('<p>Dropped</p>'))
    await advance(DAY)
    await addVersion(id, designOf('<p>Left</p>'))
    await advance(10 * DAY)

    await setOwn(`/api/artefacts/${id}`, 'days_3', true).expect(204)
    await cleanUp()
    await advance(HOUR)
    await cleanUp()

    expect(await files().has(sha256Of('<p>Dropped</p>'))).toBe(false)
    expect((await sam.get(`/api/artefacts/${id}/versions/2/content`).expect(200)).text).toContain(
      '<p>Left</p>',
    )
  })

  it('opens a version restored after it was listed for deletion, also after the files are removed', async () => {
    const id = await markdown('Restored tide')
    await advance(DAY)
    await addVersion(id, 'Restoring tide')
    await advance(10 * DAY)

    expect(await olderOf(`/api/artefacts/${id}`, 'days_3')).toEqual({ versions: 1, items: 1 })
    await sam.post(`/api/artefacts/${id}/versions/1/restore`).expect(201)
    await setOwn(`/api/artefacts/${id}`, 'days_3', true).expect(204)
    await cleanUp()
    await advance(HOUR)
    await cleanUp()

    expect(await versionsOf(`/api/artefacts/${id}`)).toEqual([3])
    expect((await sam.get(`/api/artefacts/${id}/versions/3/content`).expect(200)).text).toBe('Restored tide')
    expect(await files().has(sha256Of('Restored tide'))).toBe(true)
  })
})

describe('what the rules keep for other parts of the app', () => {
  it('answers changed_since for a base version that was deleted', async () => {
    const id = await markdown('One')
    await advance(DAY)
    await addVersion(id, 'Two')
    await advance(DAY)
    await addVersion(id, 'Three')
    await advance(10 * DAY)
    await setOwn(`/api/artefacts/${id}`, 'days_3', true).expect(204)
    await cleanUp()

    const refused = await sam
      .post(`/api/artefacts/${id}/versions?base=2`)
      .type('application/octet-stream')
      .send('Four')
      .expect(409)

    expect(refused.body.code).toBe('changed_since')
  })

  it('answers changed_since for a design whose base version was deleted', async () => {
    const id = await design(artboard('<h1>One</h1>'))
    await advance(DAY)
    await addVersion(id, designOf('<h1>Two</h1>', 80))
    await advance(DAY)
    await addVersion(id, designOf('<h1>Three</h1>', 160))
    await advance(10 * DAY)
    await setOwn(`/api/artefacts/${id}`, 'days_3', true).expect(204)
    await cleanUp()

    const refused = await sam
      .post(`/api/artefacts/${id}/versions?base=2`)
      .type('application/octet-stream')
      .send(designOf('<h1>Four</h1>', 240))
      .expect(409)

    expect(refused.body.code).toBe('changed_since')
  })

  it('shows the last Typst version that compiles when the one beside it was deleted', async () => {
    const id = await typst('= Invoice')
    await sam.post(`/api/comments/artefact/${id}`, { body: 'Keep this one.' }).expect(201)
    await advance(20 * 60)
    await addVersion(id, '= Invoice\n#missing()')
    await advance(20 * 60)
    await addVersion(id, '= Invoice\n#missing()\nAgain')
    await advance(10 * DAY)
    await setOwn(`/api/artefacts/${id}`, 'days_3', true).expect(204)
    await cleanUp()

    expect(await versionsOf(`/api/artefacts/${id}`)).toEqual([3, 1])

    const shown = await sam.get(`/api/artefacts/${id}/versions/3/typst`).expect(200)

    expect(shown.body.shownVersion).toBe(1)
    expect(shown.body.pages).toHaveLength(1)
    await sam.get(`/api/artefacts/${id}/versions/2/typst`).expect(404)
  })
})

describe('who may change a rule', () => {
  it('hides the rule of another person', async () => {
    const artefact = await markdown('One')
    const skeleton = await page('One')
    const alex = await test.person('alex')

    await alex.get(`/api/artefacts/${artefact}/versions-to-keep/older`).expect(404)
    await alex.put(`/api/artefacts/${artefact}/versions-to-keep`, { rule: 'all' }).expect(404)
    await alex.get(`/api/pages/${skeleton}/versions-to-keep/older`).expect(404)
    await alex.put(`/api/pages/${skeleton}/versions-to-keep`, { rule: 'all' }).expect(404)
  })

  it('refuses a connection for agents', async () => {
    const artefact = await markdown('One')
    const { token } = (await sam.post('/api/connections', { access: 'group', name: 'Web', groupId: work }))
      .body
    const call = (path: string) => request(test.server).get(path).set('Authorization', `Bearer ${token}`)

    const refused = await call('/api/settings/versions-to-keep/older').expect(403)

    expect(refused.body.code).toBe('agents_use_mcp')
    await call(`/api/artefacts/${artefact}/versions-to-keep/older`).expect(403)

    for (const path of ['/api/settings', `/api/artefacts/${artefact}`]) {
      await request(test.server)
        .put(`${path}/versions-to-keep`)
        .set('Authorization', `Bearer ${token}`)
        .send({ rule: 'days_3', confirmed: true })
        .expect(403)
    }

    expect((await sam.get('/api/settings').expect(200)).body.versionsToKeep).toBe('all')
  })

  it('refuses a rule that is not one of the six', async () => {
    const artefact = await markdown('One')

    await sam.put(`/api/artefacts/${artefact}/versions-to-keep`, { rule: 'days_1' }).expect(400)
    await setGeneral('forever').expect(400)
  })
})

describe('an import after versions were deleted', () => {
  let mycelium: TestMycelium
  let other: TestApp
  let person: TestPerson

  beforeAll(async () => {
    mycelium = await TestMycelium.start()
    other = await createTestApp({ MYCELIUM_URL: mycelium.url })
    person = await other.person('Sam')
  })
  afterEach(() => {
    mycelium.exported = { groups: [], chats: [], collections: [], pages: [], artefacts: [] }
  })
  afterAll(async () => {
    await other.close()
    await mycelium.close()
  })

  const status = async () => (await person.get('/api/import').expect(200)).body
  const finished = (state: string) =>
    vi.waitFor(async () => expect((await status()).state).toBe(state), { timeout: 10_000 })

  it('does not bring the deleted versions back', async () => {
    const tides = mycelium.artefact('markdown', 'Tide table', ['# One', '# Two', '# Three'])

    await person.post('/api/import/mycelium', { token: TOKEN }).expect(202)
    await finished('done')

    expect((await person.get(`/api/artefacts/${tides.id}/versions`).expect(200)).body).toHaveLength(3)

    await person
      .put(`/api/artefacts/${tides.id}/versions-to-keep`, { rule: 'days_3', confirmed: true })
      .expect(204)
    await other.app.get(RetentionService).cleanUp()

    const left = (await person.get(`/api/artefacts/${tides.id}/versions`).expect(200)).body

    expect(left).toHaveLength(1)

    tides.versions.push({ ...tides.versions[0]!, version: 4, sha256: mycelium.file('# Four') })
    await person.post('/api/import/mycelium', { token: TOKEN }).expect(202)
    await vi.waitFor(async () => expect((await status()).state).not.toBe('importing'), {
      timeout: 10_000,
    })

    expect((await status()).kinds.artefacts.problems).toEqual([
      { title: 'Tide table', reason: 'It was changed here since the last import' },
    ])
    const kept = (await person.get(`/api/artefacts/${tides.id}/versions`).expect(200)).body

    expect(kept).toHaveLength(1)
  })
})
