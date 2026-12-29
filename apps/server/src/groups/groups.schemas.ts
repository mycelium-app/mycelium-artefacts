import { z } from 'zod'

const name = z.string().trim().min(1, 'Enter a name.').max(100, 'Name must be 100 characters or fewer.')
const look = z.string().max(40).nullable().optional()

export const newGroup = z.object({ name, icon: look, colour: look })
export const changeGroup = newGroup.partial().extend({ position: z.number().int().min(0).optional() })

export const groupRemoval = z.object({ moveTo: z.uuid().optional() })

export type GroupRemoval = z.infer<typeof groupRemoval>
export type NewGroup = z.infer<typeof newGroup>
export type ChangeGroup = z.infer<typeof changeGroup>
