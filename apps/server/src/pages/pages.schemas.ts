import { z } from 'zod'

import { requiredText, withoutNul } from '../common/text.js'
import type { AuthorKind } from '../db/schema.js'
import type { VersionRule } from '../retention/retention.schemas.js'

const title = requiredText(300, 'Enter a title.', 'Title must be 300 characters or fewer.')

export const pageBody = z
  .string()
  .max(1_000_000, 'The page must be 1,000,000 characters or fewer.')
  .transform(withoutNul)

export const newPage = z.object({
  collectionId: z.uuid(),
  parentId: z.uuid().nullable().default(null),
  title: title.default('Untitled'),
  body: pageBody.default(''),
})
export const pageChange = z.object({
  title: title.optional(),
  place: z
    .object({
      collectionId: z.uuid(),
      parentId: z.uuid().nullable().default(null),
      position: z.number().int().min(0).default(100_000),
    })
    .optional(),
})
export const pageVersionNumber = z.coerce.number().int().min(1)

export type NewPage = z.infer<typeof newPage>
export type PageChange = z.infer<typeof pageChange>
export type PagePlace = NonNullable<PageChange['place']>

export type PageSummary = {
  id: string
  collectionId: string
  parentId: string | null
  title: string
  position: number
  version: number
  versionsToKeep: VersionRule | null
  followsCollection: boolean
  isReadOnly: boolean
  isInstructions: boolean
  address: string | null
  isPublic: boolean
  isStarred: boolean
  editedByKind: AuthorKind
  editedByName: string
  editedAt: Date
  createdAt: Date
}

export type Page = PageSummary & { body: string }

export type PageVersion = {
  version: number
  title: string
  authorKind: AuthorKind
  authorName: string
  createdAt: Date
  updatedAt: Date
}

export type PageWrite = { base: number; title?: string | undefined; body: string; reason: string }

export type PageWritten = { page: Page; suggestionId: string | null }
