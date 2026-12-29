import { z } from 'zod'

import type { Reader } from '../auth/actor.js'

export const level = z.enum(['none', 'view', 'suggest', 'edit'])
export const readerKind = z.enum(['group', 'chat'])
export const targetKind = z.enum(['artefact', 'page', 'collection'])
export const levelChange = z.object({ level })
export const requestedLevel = z.enum(['view', 'suggest', 'edit'])

export const decision = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('decline') }),
  z.object({ decision: z.literal('allow'), level: requestedLevel }),
])

export type Level = z.infer<typeof level>
export type TargetKind = z.infer<typeof targetKind>
export type Target = { kind: TargetKind; id: string }
export type LevelChange = z.infer<typeof levelChange>
export type Decision = z.infer<typeof decision>

export type Access = {
  followsCollection: boolean
  collectionId: string | null
  readers: { reader: Reader; name: string; level: Level }[]
}

export type AccessRequest = {
  id: string
  target: Target & { title: string }
  reader: Reader
  readerName: string
  level: Level
  reason: string
  requestedBy: string
  state: 'requested' | 'accepted' | 'declined'
  createdAt: Date
}
