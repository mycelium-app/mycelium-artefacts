import { z } from 'zod'

import { VERSION_RULES } from '../constants.js'

export const versionRule = z.enum(VERSION_RULES)

export type VersionRule = z.infer<typeof versionRule>
export type VersionAmount = { kind: 'days' | 'newest'; amount: number }
export type RuleCount = { versions: number; items: number }

export const versionAmounts: Record<VersionRule, VersionAmount | null> = {
  all: null,
  days_30: { kind: 'days', amount: 30 },
  days_7: { kind: 'days', amount: 7 },
  days_3: { kind: 'days', amount: 3 },
  newest_50: { kind: 'newest', amount: 50 },
  newest_20: { kind: 'newest', amount: 20 },
}

export const ruleQuery = z.object({ rule: versionRule.optional() })
export const generalChange = z.object({ rule: versionRule, confirmed: z.boolean().default(false) })
export const itemChange = z.object({
  rule: versionRule.nullable(),
  confirmed: z.boolean().default(false),
})

export type RuleQuery = z.infer<typeof ruleQuery>
export type GeneralChange = z.infer<typeof generalChange>
export type ItemChange = z.infer<typeof itemChange>

export function keepsAtLeast(next: VersionRule, current: VersionRule): boolean {
  if (next === 'all' || next === current) {
    return true
  }

  const nextAmount = versionAmounts[next]
  const currentAmount = versionAmounts[current]

  return (
    nextAmount !== null &&
    currentAmount !== null &&
    nextAmount.kind === currentAmount.kind &&
    nextAmount.amount >= currentAmount.amount
  )
}
