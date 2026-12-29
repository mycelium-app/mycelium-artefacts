import type { Studio } from './harness'

type Made = { id: string }

const RELEASING = `A release is one tag on the main branch. See [Architecture](page:ARCHITECTURE) for what gets built.

## Before you tag

- [x] Every change is merged
- [x] The release notes are written
- [ ] Someone has tried the build

> [!WARNING]
> Never tag on a Friday. Nobody is around at the weekend to undo it.

![Webhook retry screens](artefact:SCREENS)

## Tag it

Push one tag.

## After publishing

Watch the rollout.

## If it goes wrong

Publish the version before.
`

const DESIGN = JSON.stringify({
  pages: [
    {
      id: 'p1',
      name: 'Page 1',
      items: [
        {
          id: 'a1',
          type: 'artboard',
          name: '1. Failed deliveries',
          x: 0,
          y: 0,
          w: 640,
          h: 430,
          html: '<!doctype html><title>Failed deliveries</title><h1>Failed deliveries</h1>',
        },
        {
          id: 'a2',
          type: 'artboard',
          name: '2. Retry now',
          x: 700,
          y: 0,
          w: 640,
          h: 430,
          html: '<!doctype html><title>Retry now</title><button>Retry now</button>',
        },
      ],
    },
  ],
})

export type Harbour = {
  work: string
  home: string
  harbour: string
  releasing: string
  afterPublishing: string
  architecture: string
  screens: string
}

export async function fillHarbour({ app, sam }: Studio): Promise<Harbour> {
  const post = async (path: string, body: object): Promise<string> => {
    const answer = await sam.post(path, body).expect(201)

    return (answer.body as Made).id
  }
  const at = (iso: string) => new Date(iso)

  const work = await post('/api/groups', { name: 'Work' })
  const home = await post('/api/groups', { name: 'Home' })
  const collection = (name: string, icon: string, colour: string | null, description = '') =>
    post('/api/collections', { name, icon, colour, description })
  const harbour = await collection(
    'harbour',
    'waves',
    '#8fd3e8',
    'How harbour is built, released and repaired.',
  )
  const ledger = await collection('ledger', 'card', '#f2b98a')
  const tidepool = await collection('tidepool', 'box', '#8ed8ac')
  const handbook = await collection('Handbook', 'notebook', null)

  const artefact = async (
    kind: string,
    title: string,
    collectionId: string,
    updatedAt: string,
    content?: string,
  ) => {
    const id = await post('/api/artefacts', { kind, title, collectionId, content })
    await app.db
      .updateTable('artefacts')
      .set({ updatedAt: at(updatedAt) })
      .where('id', '=', id)
      .execute()

    return id
  }
  const screens = await artefact('design', 'Webhook retry screens', harbour, '2027-01-04T11:05:00Z', DESIGN)
  await artefact('dashboard', 'Delivery dashboard', harbour, '2027-01-04T09:30:00Z')
  await artefact('slides', '2.4 launch', harbour, '2027-01-03T10:00:00Z')
  await artefact('design', 'Invoice list', ledger, '2027-01-02T10:00:00Z')
  await artefact('design', 'Login screens', tidepool, '2026-12-28T10:00:00Z')
  await artefact('typst', 'Hosting quote', tidepool, '2026-12-27T10:00:00Z')
  await artefact('dashboard', 'Image sizes', tidepool, '2026-12-26T10:00:00Z')
  await artefact('slides', 'Year in review', handbook, '2026-12-24T10:00:00Z')

  const page = (title: string, collectionId: string, body = '', parentId: string | null = null) =>
    post('/api/pages', { title, collectionId, parentId, body })
  const releasing = await page('Releasing', harbour)
  const afterPublishing = await page('After publishing', harbour, 'Watch the rollout.', releasing)
  const architecture = await page(
    'Architecture',
    harbour,
    'A failed webhook waits, then the queue will retry it after 1, 4 and 16 seconds.',
  )
  await page('Queues', harbour, 'One queue for each customer.', architecture)
  await page(
    'Known failures',
    harbour,
    'The image build can time out. Retry it once before you look further.',
  )
  await page('Closing the month', ledger)
  await page('Packaging', tidepool)
  await page('Holidays', handbook)

  for (const readable of [harbour, ledger, tidepool]) {
    await sam.put(`/api/access/collection/${readable}/group/${work}`, { level: 'edit' }).expect(200)
  }

  await sam.put(`/api/access/collection/${handbook}/group/${home}`, { level: 'view' }).expect(200)

  const body = RELEASING.replace('ARCHITECTURE', architecture).replace('SCREENS', screens)
  await app.db
    .updateTable('pages')
    .set({
      body,
      document: null,
      editedByKind: 'agent',
      editedByName: 'Release captain',
      editedAt: at('2027-01-04T11:20:00Z'),
    })
    .where('id', '=', releasing)
    .execute()
  await app.db.updateTable('pageVersions').set({ body }).where('pageId', '=', releasing).execute()
  await app.db
    .updateTable('pages')
    .set({ editedAt: at('2027-01-01T10:00:00Z') })
    .where('id', '=', architecture)
    .execute()

  return { work, home, harbour, releasing, afterPublishing, architecture, screens }
}
