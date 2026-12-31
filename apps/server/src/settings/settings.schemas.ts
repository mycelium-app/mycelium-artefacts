import { z } from 'zod'

import type { VersionRule } from '../retention/retention.schemas.js'

export const appearance = z.enum(['system', 'light', 'dark'])
export const settingsChange = z.object({
  appearance: appearance.optional(),
  designSystemId: z.uuid().nullable().optional(),
})

export type Appearance = z.infer<typeof appearance>
export type SettingsChange = z.infer<typeof settingsChange>
export type Settings = {
  appearance: Appearance
  designSystemId: string | null
  versionsToKeep: VersionRule
  pagesDomain: string
}
