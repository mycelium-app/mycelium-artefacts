import { z } from 'zod'

import { withoutNul } from '../common/text.js'
import type { ArtefactKind } from '../db/schema.js'

export const searchQuery = z.object({
  q: z.string().max(4000).transform(withoutNul),
  kind: z.enum(['pages', 'artefacts']).optional(),
  collectionId: z.uuid().optional(),
})

export type SearchQuery = z.infer<typeof searchQuery>
export type SnippetPart = { text: string; isHit: boolean }

export type SearchHit = {
  kind: 'page' | 'artefact'
  id: string
  artefactKind: ArtefactKind | null
  title: string
  collectionId: string | null
  collectionName: string | null
  editedAt: Date
  snippet: SnippetPart[]
}
