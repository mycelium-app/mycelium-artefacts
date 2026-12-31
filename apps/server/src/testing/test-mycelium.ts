import { createHash, randomUUID } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

import express from 'express'

import type { myceliumExport } from '../imports/imports.schemas.js'
import type { z } from 'zod'

type Exported = z.input<typeof myceliumExport>
type ExportedArtefact = Exported['artefacts'][number]
type ExportedPage = Exported['pages'][number]

export const TOKEN = 'an-invented-export-token'
const SAM = { kind: 'person', name: 'Sam' } as const
const AGENT = { kind: 'agent', name: 'Tidy the harbour' } as const

export class TestMycelium {
  readonly files = new Map<string, Buffer>()
  readonly freezes: boolean[] = []
  readonly filesRead: string[] = []
  mostFilesAtOnce = 0
  private filesInFlight = 0
  isFailing = false
  filesUntilTokenIsRefused = Infinity
  delay: Promise<void> = Promise.resolve()
  exported: Exported = { groups: [], chats: [], collections: [], pages: [], artefacts: [] }

  private constructor(
    private readonly server: Server,
    readonly url: string,
  ) {}

  static async start(): Promise<TestMycelium> {
    const app = express()
    const server = createServer(app)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))

    const mycelium = new TestMycelium(server, `http://127.0.0.1:${(server.address() as AddressInfo).port}`)
    mycelium.route(app)

    return mycelium
  }

  file(content: string): string {
    const bytes = Buffer.from(content)
    const sha256 = createHash('sha256').update(bytes).digest('hex')
    this.files.set(sha256, bytes)

    return sha256
  }

  artefact(
    kind: ExportedArtefact['kind'],
    title: string,
    contents: string[],
    more: Partial<ExportedArtefact> = {},
  ) {
    const artefact: ExportedArtefact = {
      id: randomUUID(),
      kind,
      title,
      address: title.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-'),
      public: false,
      design_system_id: null,
      chat_id: null,
      access: [],
      created_at: '2026-11-02T09:00:00Z',
      updated_at: '2026-11-03T09:00:00Z',
      versions: contents.map((content, index) => ({
        version: index + 1,
        media_type: kind === 'markdown' ? 'text/markdown' : 'application/json',
        sha256: this.file(content),
        note: null,
        author: index === 0 ? AGENT : SAM,
        created_at: `2026-11-${String(index + 2).padStart(2, '0')}T09:00:00Z`,
      })),
      comments: [],
      data: [],
      ...more,
    }
    this.exported.artefacts.push(artefact)

    return artefact
  }

  page(collectionId: string, title: string, body: string, more: Partial<ExportedPage> = {}) {
    const page: ExportedPage = {
      id: randomUUID(),
      collection_id: collectionId,
      parent_id: null,
      title,
      body,
      position: 0,
      layer: null,
      access: null,
      author: SAM,
      created_at: '2026-11-02T09:00:00Z',
      edited_at: '2026-11-04T09:00:00Z',
      ...more,
    }
    this.exported.pages.push(page)

    return page
  }

  async close(): Promise<void> {
    this.server.closeAllConnections()
    await new Promise<void>((resolve) => this.server.close(() => resolve()))
  }

  private route(app: express.Express): void {
    app.use(express.json())
    app.use('/api/v1/export', (request, response, next) => {
      if (request.headers.authorization === `Bearer ${TOKEN}` && this.filesUntilTokenIsRefused > 0) {
        next()
      } else {
        response.status(401).json({ error: 'unauthorised', message: 'Sign in to continue.' })
      }
    })
    app.get('/api/v1/export', (_, response) => {
      response.json(this.exported)
    })
    app.get('/api/v1/export/files/:sha256', async (request, response) => {
      this.filesRead.push(request.params.sha256)
      this.filesInFlight += 1
      this.mostFilesAtOnce = Math.max(this.mostFilesAtOnce, this.filesInFlight)
      response.on('close', () => (this.filesInFlight -= 1))
      await this.delay
      const content = this.files.get(request.params.sha256)
      this.filesUntilTokenIsRefused -= 1

      if (this.isFailing) {
        response.status(500).end()
      } else if (content) {
        response.type('application/octet-stream').send(content)
      } else {
        response.status(404).json({ error: 'not_found', message: 'That file was not found.' })
      }
    })
    app.put('/api/v1/export/read-only', (request, response) => {
      this.freezes.push(request.body.read_only)
      response.status(204).end()
    })
  }
}
