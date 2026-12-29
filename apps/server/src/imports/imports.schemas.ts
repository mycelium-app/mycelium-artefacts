import { z } from 'zod'

const digest = z.string().regex(/^[0-9a-f]{64}$/)
const moment = z.coerce.date()
const author = z.object({ kind: z.enum(['person', 'agent']), name: z.string() })
const access = z.array(
  z
    .object({
      group_id: z.string().optional(),
      chat_id: z.string().optional(),
      level: z.enum(['view', 'suggest', 'edit']),
    })
    .refine((entry) => (entry.group_id === undefined) !== (entry.chat_id === undefined)),
)

const collection = z.object({
  id: z.string(),
  name: z.string(),
  builtin: z.enum(['instructions', 'swarm']).nullable(),
  position: z.number().int(),
  access,
})

const page = z.object({
  id: z.string(),
  collection_id: z.string(),
  parent_id: z.string().nullable(),
  title: z.string(),
  body: z.string(),
  position: z.number().int(),
  layer: z.string().nullable(),
  access: access.nullable(),
  author,
  edited_at: moment,
  created_at: moment,
  versions: z
    .array(z.object({ title: z.string(), body: z.string(), author, created_at: moment }))
    .default([]),
})

const artefact = z.object({
  id: z.uuid(),
  kind: z.enum([
    'design',
    'page',
    'markdown',
    'drawing',
    'typst',
    'doc',
    'slides',
    'dashboard',
    'motion',
    'design_system',
    'file',
  ]),
  title: z.string(),
  address: z.string(),
  public: z.boolean(),
  design_system_id: z.uuid().nullable(),
  chat_id: z.string().nullable(),
  access,
  created_at: moment,
  updated_at: moment,
  versions: z
    .array(
      z.object({
        version: z.number().int().positive(),
        media_type: z.string(),
        sha256: digest,
        note: z.string().nullable(),
        author,
        created_at: moment,
      }),
    )
    .min(1),
  comments: z.array(
    z.object({
      id: z.uuid(),
      body: z.string(),
      anchor: z.unknown(),
      resolved: z.boolean(),
      author,
      created_at: moment,
    }),
  ),
  data: z.array(z.object({ key: z.string(), value: z.json(), updated_at: moment })),
})

export const myceliumExport = z.object({
  groups: z.array(z.object({ id: z.string(), name: z.string() })),
  chats: z.array(z.object({ id: z.string(), title: z.string() })),
  collections: z.array(collection),
  pages: z.array(page),
  artefacts: z.array(artefact),
})

export type MyceliumExport = z.infer<typeof myceliumExport>
export type ExportedAccess = z.infer<typeof access>
export type ExportedAuthor = z.infer<typeof author>
export type ExportedCollection = z.infer<typeof collection>
export type ExportedPage = z.infer<typeof page>
export type ExportedArtefact = z.infer<typeof artefact>

export type ImportProblem = {
  id: string
  title: string
  reason: string
  canDownload: boolean
}

export type ImportKind = 'artefacts' | 'pages' | 'instructions' | 'publicLinks'
export type KindProgress = { total: number; done: number; problems: { title: string; reason: string }[] }

export const tokenImport = z.object({ token: z.string().min(1).max(4000) })
export type TokenImport = z.infer<typeof tokenImport>

export type ImportStatus = {
  state: 'signed_out' | 'waiting' | 'reading' | 'ready' | 'importing' | 'done'
  signInUrl: string | null
  counts: { artefacts: number; pages: number; comments: number; publicLinks: number } | null
  kinds: Record<ImportKind, KindProgress> | null
  problems: ImportProblem[]
  progress: { done: number; total: number } | null
  error: string | null
}
