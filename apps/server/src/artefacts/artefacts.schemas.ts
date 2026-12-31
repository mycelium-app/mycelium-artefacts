import { z } from 'zod'

import { requiredText, withoutNul } from '../common/text.js'
import type { AuthorKind } from '../db/schema.js'
import type { VersionRule } from '../retention/retention.schemas.js'

const title = requiredText(200, 'Enter a title.', 'Title must be 200 characters or fewer.')
const note = z
  .string()
  .max(1000, 'Note must be 1,000 characters or fewer.')
  .transform((value) => withoutNul(value).trim() || null)
  .nullable()
  .default(null)
const mediaType = z
  .string()
  .max(100)
  .regex(/^[\w.+-]+\/[\w.+-]+$/, 'Give the media type as type/subtype, for example application/pdf.')
  .transform((value) => value.toLowerCase())

export const artefactKind = z.enum([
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
])

const place = {
  title,
  collectionId: z.uuid().nullable().default(null),
}

export const newArtefact = z.object({
  ...place,
  kind: artefactKind.exclude(['file']),
  designSystemId: z.uuid().nullable().optional(),
  content: z.string().optional(),
})
export const uploadedArtefact = z.object({
  ...place,
  kind: artefactKind.default('file'),
  mediaType: mediaType.optional(),
})
export const artefactChange = z.object({
  title: title.optional(),
  designSystemId: z.uuid().nullable().optional(),
  collectionId: z.uuid().nullable().optional(),
})
export const newVersion = z.object({ base: z.coerce.number().int().min(1), note })
export const contentQuery = z.object({
  references: z.stringbool().default(false),
  html: z.stringbool().default(true),
})
export const versionNumber = z.coerce.number().int().min(1)
export const dataKey = z
  .string()
  .trim()
  .regex(/^[^\p{Cc}]{1,200}$/u, 'Use a key of 1 to 200 characters without control characters.')

export const dataValue = z.object({ value: z.json() })

export type NewArtefact = z.infer<typeof newArtefact>
export type UploadedArtefact = z.infer<typeof uploadedArtefact>
export type ArtefactChange = z.infer<typeof artefactChange>
export type NewVersion = z.infer<typeof newVersion>
export type ContentQuery = z.infer<typeof contentQuery>
export type DataValue = z.infer<typeof dataValue>

export type Artefact = {
  id: string
  kind: z.infer<typeof artefactKind>
  title: string
  latestVersion: number
  mediaType: string
  size: number
  collectionId: string | null
  followsCollection: boolean
  groupIds: string[]
  designSystemId: string | null
  versionsToKeep: VersionRule | null
  address: string | null
  isPublic: boolean
  isStarred: boolean
  hasThumbnail: boolean
  chatId: string | null
  createdByKind: AuthorKind
  createdByName: string
  editedByKind: AuthorKind
  editedByName: string
  createdAt: Date
  updatedAt: Date
}

export type ArtefactVersion = {
  version: number
  mediaType: string
  size: number
  note: string | null
  authorKind: AuthorKind
  authorName: string
  createdAt: Date
}

export type ContentVersion = number | 'latest' | { proposed: string }
export type Content = { mediaType: string; sha256: string; body: Buffer }
export type Saved = { outcome: 'saved'; artefact: Artefact } | { outcome: 'suggested'; suggestionId: string }
export type DataEntry = { key: string; value: unknown; updatedAt: Date }
