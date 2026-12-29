import { z } from 'zod'

import { requiredText } from '../common/text.js'
import { ESCAPED_NUL, MOST_ANCHOR_CHARACTERS } from '../constants.js'
import type { AuthorKind } from '../db/schema.js'

export const commentTarget = z.enum(['artefact', 'page'])

export const newComment = z.object({
  body: requiredText(10_000, 'Write a comment.', 'Comment must be 10,000 characters or fewer.'),
  parentId: z.uuid().nullable().default(null),
  anchor: z
    .record(z.string(), z.json())
    .refine((anchor) => JSON.stringify(anchor).length <= MOST_ANCHOR_CHARACTERS, 'The anchor is too long.')
    .refine((anchor) => !ESCAPED_NUL.test(JSON.stringify(anchor)), 'The anchor has a NUL character.')
    .nullable()
    .default(null),
})
export const commentChange = z.object({ resolved: z.boolean() })

export type NewComment = z.infer<typeof newComment>
export type CommentChange = z.infer<typeof commentChange>
export type CommentTarget = { kind: z.infer<typeof commentTarget>; id: string }

export type Comment = {
  id: string
  parentId: string | null
  body: string
  anchor: unknown
  resolved: boolean
  authorKind: AuthorKind
  authorName: string
  createdAt: Date
}
