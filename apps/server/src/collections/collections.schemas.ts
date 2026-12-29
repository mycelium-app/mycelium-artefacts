import { z } from 'zod'

import { requiredText, withoutNul } from '../common/text.js'

const fields = {
  name: requiredText(200, 'Enter a name.', 'Name must be 200 characters or fewer.'),
  description: z
    .string()
    .max(2000, 'Description must be 2,000 characters or fewer.')
    .transform((value) => withoutNul(value).trim()),
  icon: z.string().max(100).nullable(),
  colour: z.string().max(100).nullable(),
}

export const newCollection = z.object({
  name: fields.name,
  description: fields.description.default(''),
  icon: fields.icon.default(null),
  colour: fields.colour.default(null),
})
export const collectionChange = z.object({ ...fields, position: z.number().int().min(0) }).partial()

export type NewCollection = z.infer<typeof newCollection>
export type CollectionChange = z.infer<typeof collectionChange>

export type Collection = {
  id: string
  name: string
  description: string
  icon: string | null
  colour: string | null
  position: number
  builtin: 'instructions' | 'swarm' | null
  address: string | null
  isPublic: boolean
  isStarred: boolean
  groupIds: string[]
}
