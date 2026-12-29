import { z } from 'zod'

import { LONGEST_ADDRESS } from '../constants.js'

export const addressName = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, 'Enter an address.')
  .max(LONGEST_ADDRESS, `Address must be ${LONGEST_ADDRESS} characters or fewer.`)
  .regex(
    /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/,
    'Use letters, numbers and hyphens, and start and end with a letter or number.',
  )

export const addressChange = z.object({
  name: addressName.optional(),
  isPublic: z.boolean().optional(),
})

export type AddressChange = z.infer<typeof addressChange>

export type Address = {
  name: string
  url: string
  isPublic: boolean
  isSaved: boolean
  inside: string[]
  privateArtefacts: { id: string; title: string }[]
}
