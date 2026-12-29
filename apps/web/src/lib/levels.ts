import type { Level } from './wire'

export const LEVELS: { value: Level; label: string }[] = [
  { value: 'edit', label: 'Can edit' },
  { value: 'suggest', label: 'Can suggest' },
  { value: 'view', label: 'Can view' },
  { value: 'none', label: 'No access' },
]

export const LEVEL_VERBS = { edit: 'edit', suggest: 'suggest changes to', view: 'open' } as const
