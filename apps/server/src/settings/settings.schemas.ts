import { z } from 'zod'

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
  pagesDomain: string
  canImport: boolean
}
