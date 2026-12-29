import { z } from 'zod'

import type { AuthorKind, RequestState } from '../db/schema.js'

export const suggestionTarget = z.enum(['artefact', 'page'])
export const suggestionDecision = z.object({ decision: z.enum(['accept', 'decline']) })

export type SuggestionDecision = z.infer<typeof suggestionDecision>
export type SuggestionTarget = { kind: z.infer<typeof suggestionTarget>; id: string }

export type Suggestion = {
  id: string
  target: SuggestionTarget
  baseVersion: number
  reason: string
  authorKind: AuthorKind
  authorName: string
  state: RequestState
  createdAt: Date
}
