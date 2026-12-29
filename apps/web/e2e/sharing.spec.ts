import { AccessService } from '@artefacts/server/access/access.service'
import { ConnectionsService } from '@artefacts/server/connections/connections.service'
import { createHash } from 'node:crypto'
import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { fillHarbour, type Harbour } from './harbour'
import { DESKTOP, openStudio, PHONE, sidewaysOverflow, type Studio } from './harness'

const PUBLIC_KEY = 'ed25519:11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo'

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

const levelsOf = async (target: string) =>
  Object.fromEntries(
    (await studio.sam.get(`/api/access/${target}`).expect(200)).body.readers.map(
      (each: { name: string; level: string }) => [each.name, each.level],
    ),
  )

describe('Share', () => {
  it('gives another group access, and changes and removes it', async () => {
    const page = await studio.open(`/artefacts/${harbour.screens}`)
    await page.getByRole('button', { name: 'Share' }).click()
    const panel = page.getByRole('dialog', { name: 'Share Webhook retry screens' })
    await panel.getByText('Everyone in Work').waitFor()

    await panel.getByRole('button', { name: 'Add a group' }).click()
    await page.getByRole('menuitem', { name: 'Home' }).click()
    await panel.getByRole('button', { name: 'Access for Home: Can view' }).click()
    await page.getByRole('option', { name: 'Can suggest' }).click()

    await expect
      .poll(() => levelsOf(`artefact/${harbour.screens}`))
      .toEqual({ Work: 'edit', Home: 'suggest' })

    await panel.getByRole('button', { name: 'Access for Home: Can suggest' }).click()
    await page.getByRole('option', { name: 'No access' }).click()
    await expect.poll(() => levelsOf(`artefact/${harbour.screens}`)).toEqual({ Work: 'edit', Home: 'none' })
    expect(await panel.getByText('Home').count()).toBe(0)
    expect(studio.problems).toEqual([])
  })

  it('makes a page public with what is inside, at an address a person can change', async () => {
    const page = await studio.open(`/pages/${harbour.releasing}`, PHONE)
    await page.getByRole('button', { name: 'Share' }).click()
    const panel = page.getByRole('dialog', { name: 'Share Releasing' })

    await panel.getByRole('switch', { name: 'Public link' }).click()
    await panel.getByText('releasing.pages.test').waitFor()
    await panel.getByText('Includes After publishing, and any page added inside Releasing later.').waitFor()
    await panel.getByRole('button', { name: 'Make public' }).click()
    await panel.getByText('Webhook retry screens is private').waitFor({ state: 'detached' })

    await panel.getByRole('button', { name: 'Change the address' }).click()
    await panel.getByRole('textbox', { name: 'Address' }).fill('webhook-retry-screens')
    await panel.getByRole('button', { name: 'Save' }).click()
    await panel.getByRole('alert').getByText('This address is already used').waitFor()
    await panel.getByRole('textbox', { name: 'Address' }).fill('how-we-release')
    await panel.getByRole('button', { name: 'Save' }).click()
    await panel.getByText('how-we-release.pages.test').waitFor()
    await panel.getByRole('button', { name: 'Copy link' }).click()

    await page.getByText('Copy it from here: http://how-we-release.pages.test').waitFor()
    expect(await sidewaysOverflow(page)).toBe(0)
  })

  it('puts the access back when it cannot be saved', async () => {
    const page = await studio.open(`/collections/${harbour.harbour}`)
    await page.route('**/api/access/**', (route) =>
      route.request().method() === 'PUT' ? route.abort() : route.continue(),
    )
    await page.getByRole('button', { name: 'Share' }).click()
    await page.getByRole('button', { name: 'Access for Work: Can edit' }).click()
    await page.getByRole('option', { name: 'Can view' }).click()

    await page.getByRole('alert').getByText('The access was not changed.').waitFor()
    await page.getByRole('button', { name: 'Access for Work: Can edit' }).waitFor()
  })
})

it('lets a person answer an agent that asks for access, with less than it asked for', async () => {
  const { sam, app } = studio
  const token = await app.app
    .get(ConnectionsService)
    .signIn(sam.ownerId, { groupId: harbour.home, name: 'Release captain' })
  const agent = await app.app
    .get(ConnectionsService)
    .agentOf(token, { tool: 'request_access', args: {}, signature: undefined })
  const target = { kind: 'artefact', id: harbour.screens } as const
  const page = await studio.open('/artefacts')

  await app.app.get(AccessService).request(agent, target, 'edit', 'The retry times are out of date.')
  const card = page.getByRole('region', { name: 'Release captain' })
  await card.getByText('Wants to edit').waitFor()
  await card.getByText('The retry times are out of date.').waitFor()
  await card.getByRole('button', { name: 'Other access' }).click()
  await page.getByRole('menuitem', { name: 'Let Home open it' }).click()
  await card.waitFor({ state: 'detached' })

  await expect.poll(() => levelsOf(`artefact/${harbour.screens}`)).toMatchObject({ Home: 'view' })
})

describe('Settings', () => {
  it('fits both sizes, and applies the appearance at once', async () => {
    for (const viewport of [DESKTOP, PHONE]) {
      const page = await studio.open('/settings', viewport)
      expect(await sidewaysOverflow(page)).toBe(0)
      await page.getByRole('button', { name: /^Appearance/ }).click()
      await page.getByRole('option', { name: 'Light' }).click()
      await expect
        .poll(() => page.evaluate(() => getComputedStyle(document.documentElement).colorScheme))
        .toBe('light')
      await page.getByRole('button', { name: /^Appearance/ }).click()
      await page.getByRole('option', { name: 'Same as the system' }).click()
      await expect
        .poll(() => page.evaluate(() => getComputedStyle(document.documentElement).colorScheme))
        .toBe('dark')
    }
  })

  it('adds, renames and removes groups, each from its own values', async () => {
    const page = await studio.open('/settings')
    const groups = page.getByRole('list', { name: 'Groups' })

    await page.getByRole('button', { name: 'Add a group' }).click()
    await page.getByRole('textbox', { name: 'Name' }).fill('Work')
    await page.getByRole('button', { name: 'Add', exact: true }).click()
    await page.getByRole('alert').getByText('A group with this name already exists').waitFor()
    await page.getByRole('textbox', { name: 'Name' }).fill('Clubs')
    await page.getByRole('button', { name: 'Add', exact: true }).click()
    await groups.getByText('Clubs').waitFor()

    await page.getByRole('button', { name: 'More for Clubs' }).click()
    await page.getByRole('menuitem', { name: 'Rename' }).click()
    await page.getByRole('textbox', { name: 'Name' }).fill('Never saved')
    await page.getByRole('button', { name: 'Cancel' }).click()
    await page.getByRole('button', { name: 'More for Home' }).click()
    await page.getByRole('menuitem', { name: 'Rename' }).click()
    expect(await page.getByRole('textbox', { name: 'Name' }).inputValue()).toBe('Home')
    await page.getByRole('button', { name: 'Cancel' }).click()

    await page.getByRole('button', { name: 'More for Work' }).click()
    await page.getByRole('menuitem', { name: 'Remove' }).click()
    await page.getByText('Move its 7 artefacts and 3 collections to').waitFor()
    await page.getByRole('button', { name: /^Move to/ }).click()
    await page.getByRole('option', { name: 'Clubs' }).click()
    await page.getByText('Everyone in Clubs can then see and change them.').waitFor()
    await page.getByRole('button', { name: 'Remove Work' }).click()
    await groups.getByText('Work').waitFor({ state: 'detached' })

    await expect.poll(() => levelsOf(`collection/${harbour.harbour}`)).toEqual({ Clubs: 'edit' })
  })

  it('connects an app for all groups, matches its groups and disconnects it', async () => {
    const page = await studio.open('/settings')
    await page.getByRole('button', { name: 'Connect an app' }).click()
    await page.getByRole('textbox', { name: 'Name' }).fill('Runtime')
    await page.getByRole('button', { name: /^Group:/ }).click()
    await page.getByRole('option', { name: 'All groups' }).click()
    await page.getByRole('button', { name: 'Connect', exact: true }).click()
    await page.getByText("Enter the app's network ID.").waitFor()
    await page.getByRole('textbox', { name: 'Network ID' }).fill('net-example')
    await page.getByRole('textbox', { name: 'Public key' }).fill(PUBLIC_KEY)
    await page.getByRole('button', { name: 'Connect', exact: true }).click()

    const done = page.getByRole('dialog', { name: 'Runtime is connected' })
    const token = (await done.getByRole('status', { name: 'Token' }).textContent()) ?? ''
    await done.getByRole('button', { name: 'Done' }).click()
    await page.getByRole('list', { name: 'Groups' }).waitFor({ state: 'detached' })

    await request(studio.app.server)
      .put('/api/connected-app/groups')
      .set('Authorization', `Bearer ${token}`)
      .send({
        groups: [
          { id: 'g-home', name: 'Home' },
          { id: 'g-lab', name: 'Lab' },
          { id: 'g-swarm', name: 'Swarm' },
        ],
      })
      .expect(200)
    await page.getByRole('button', { name: 'More for Runtime' }).click()
    await page.getByRole('menuitem', { name: 'Match groups' }).click()
    await page.getByRole('button', { name: 'Group for Home: Home' }).waitFor()
    await page.getByRole('button', { name: 'Group for Lab: New group' }).waitFor()
    await page.getByRole('button', { name: /^Group for Swarm/ }).click()
    await page.getByRole('option', { name: 'No access' }).click()
    await page.getByRole('button', { name: 'Save' }).click()
    await page.getByRole('dialog').waitFor({ state: 'detached' })

    const [runtime] = (await studio.sam.get('/api/connections').expect(200)).body.filter(
      (each: { name: string }) => each.name === 'Runtime',
    )
    const names = Object.fromEntries(
      (await studio.sam.get('/api/groups').expect(200)).body.map((each: { id: string; name: string }) => [
        each.id,
        each.name,
      ]),
    )
    expect(
      runtime.groups.map((each: { externalName: string; groupId: string | null }) => [
        each.externalName,
        names[each.groupId ?? ''],
      ]),
    ).toEqual([
      ['Home', 'Home'],
      ['Lab', 'Lab'],
      ['Swarm', undefined],
    ])

    await page.getByRole('button', { name: 'More for Runtime' }).click()
    await page.getByRole('menuitem', { name: 'Disconnect' }).click()
    await page.getByRole('button', { name: 'Disconnect', exact: true }).click()
    await page.getByRole('list', { name: 'Groups' }).waitFor()
    expect(studio.problems).toEqual([])
  })
})

describe('signing in from another app', () => {
  const RETURN = 'https://assistant.example.com/callback'
  const query = (more: Record<string, string>) =>
    new URLSearchParams({
      response_type: 'code',
      redirect_uri: RETURN,
      code_challenge: createHash('sha256').update('an-invented-verifier').digest('base64url'),
      code_challenge_method: 'S256',
      state: 'a-state',
      ...more,
    })

  it('asks for a group and returns to the app with a code', async () => {
    const { body } = await request(studio.app.server)
      .post('/oauth/register')
      .send({ client_name: 'Assistant', redirect_uris: [RETURN] })
      .expect(201)
    const page = await studio.open(`/oauth/authorize?${query({ client_id: body.client_id })}`, PHONE)
    await page.route(`${RETURN}*`, (route) => route.fulfill({ body: 'Back in the app' }))

    await page.getByRole('heading', { name: 'Let Assistant use your artefacts?' }).waitFor()
    await page.getByRole('button', { name: /^Group:/ }).click()
    await page.getByRole('option', { name: 'Home' }).click()
    await page.getByText('It can see and change everything Home can.').waitFor()
    await page.getByText('You go back to assistant.example.com.').waitFor()
    expect(await sidewaysOverflow(page)).toBe(0)
    await page.getByRole('button', { name: 'Allow' }).click()
    await page.getByText('Back in the app').waitFor()

    expect(new URL(page.url()).searchParams.get('state')).toBe('a-state')
    expect(new URL(page.url()).searchParams.get('code')).toBeTruthy()
  })

  it('lets Workspaces in as the person, without asking for a group', async () => {
    const page = await studio.open(
      `/oauth/authorize?${query({
        client_id: 'workspaces',
        redirect_uri: 'http://127.0.0.1:49152/callback',
        device: 'atlas',
      })}`,
    )
    await page.route('http://127.0.0.1:49152/**', (route) => route.fulfill({ body: 'Back in the app' }))

    await page.getByText('It can see and change everything you can.').waitFor()
    await page.getByText('You go back to Workspaces on atlas.').waitFor()
    expect(await page.getByRole('button', { name: /^Group:/ }).count()).toBe(0)
    await page.getByRole('button', { name: 'Cancel' }).click()
    await page.getByText('Back in the app').waitFor()

    expect(new URL(page.url()).searchParams.get('error')).toBe('access_denied')
  })

  it('says so when the app is not registered with this address', async () => {
    const page = await studio.open(`/oauth/authorize?${query({ client_id: 'unknown' })}`)

    await page.getByRole('heading', { name: 'This app cannot connect' }).waitFor()
    expect(await page.getByRole('button', { name: 'Allow' }).count()).toBe(0)
  })
})
