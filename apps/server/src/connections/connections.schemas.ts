import { z } from 'zod'

import { MOST_PAGE_CHARACTERS } from '../constants.js'

const name = z.string().trim().min(1, 'Enter a name.').max(100, 'Name must be 100 characters or fewer.')

export const networkId = z
  .string()
  .trim()
  .min(1, "Enter the app's network ID.")
  .max(200, 'Network ID must be 200 characters or fewer.')

export const publicKey = z
  .strictObject({ kty: z.literal('OKP'), crv: z.literal('Ed25519'), x: z.string().length(43) })
  .describe('An Ed25519 public key as a JWK')

export const newConnection = z.discriminatedUnion('access', [
  z.object({
    access: z.literal('group'),
    name,
    groupId: z.uuid(),
    waitsForSignIn: z.boolean().default(false),
  }),
  z.object({
    access: z.literal('all_groups'),
    name,
    network: networkId,
    publicKey,
  }),
])

const appItem = z.object({ id: z.string().min(1).max(200), name: z.string().trim().min(1).max(200) })

export const appGroups = z.object({
  groups: z
    .array(appItem)
    .max(500)
    .refine(
      (groups) => new Set(groups.map((group) => group.id)).size === groups.length,
      'Send each group once.',
    ),
  assistants: z
    .array(appItem.extend({ text: z.string().max(MOST_PAGE_CHARACTERS).default('') }))
    .max(500)
    .default([]),
})

export const groupMatch = z.object({ groupId: z.uuid().nullable() })

export type NewConnection = z.infer<typeof newConnection>
export type AppGroups = z.infer<typeof appGroups>
export type GroupMatch = z.infer<typeof groupMatch>

export type Connection = {
  id: string
  name: string
  access: NewConnection['access'] | 'person'
  groupId: string | null
  network: string | null
  waitsForSignIn: boolean
  createdAt: Date
  lastUsedAt: Date | null
  groups: { externalId: string; externalName: string; groupId: string | null }[]
}
