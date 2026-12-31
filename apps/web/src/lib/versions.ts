import type { VersionRule } from './wire'

type Amount = { kind: 'days' | 'newest'; amount: number }
type Place = 'settings' | 'artefact' | 'page'
type RuleOption = { value: VersionRule | null; label: string; lineAfter?: boolean }

const AMOUNTS: Record<VersionRule, Amount | null> = {
  all: null,
  days_3: { kind: 'days', amount: 3 },
  days_7: { kind: 'days', amount: 7 },
  days_30: { kind: 'days', amount: 30 },
  newest_50: { kind: 'newest', amount: 50 },
  newest_20: { kind: 'newest', amount: 20 },
}

export function keepsAtLeast(next: VersionRule, current: VersionRule): boolean {
  if (next === 'all' || next === current) {
    return true
  }

  const nextAmount = AMOUNTS[next]
  const currentAmount = AMOUNTS[current]

  return (
    nextAmount !== null &&
    currentAmount !== null &&
    nextAmount.kind === currentAmount.kind &&
    nextAmount.amount >= currentAmount.amount
  )
}

export function ruleLabel(rule: VersionRule): string {
  const amount = AMOUNTS[rule]

  if (!amount) {
    return 'All versions'
  }

  return amount.kind === 'days' ? `Last ${amount.amount} days` : `Newest ${amount.amount}`
}

export function keptText(rule: VersionRule): string {
  const amount = AMOUNTS[rule]

  if (!amount) {
    return 'Keep all versions'
  }

  return amount.kind === 'days' ? `Keep last ${amount.amount} days` : `Keep newest ${amount.amount}`
}

export function titleOf(rule: VersionRule): string {
  const amount = AMOUNTS[rule]

  if (!amount) {
    return 'Keep every version?'
  }

  return amount.kind === 'days'
    ? `Keep only the last ${amount.amount} days of versions?`
    : `Keep only the newest ${amount.amount} versions?`
}

export function versionOptions(): { value: VersionRule; label: string }[] {
  return (Object.keys(AMOUNTS) as VersionRule[]).map((value) => ({ value, label: ruleLabel(value) }))
}

export function ruleOptions(general: VersionRule): RuleOption[] {
  return [
    { value: null, label: `As in Settings (${ruleLabel(general).toLowerCase()})`, lineAfter: true },
    ...versionOptions(),
  ]
}

export function deletedText(versions: number, items: number, place: Place): string {
  const counted = (value: number) => value.toLocaleString('en-GB')
  const older = versions === 1 ? 'version' : 'versions'
  const things =
    place === 'settings'
      ? `${counted(items)} ${items === 1 ? 'artefact or page' : 'artefacts and pages'}`
      : `this ${place}`
  const verb = versions === 1 ? 'is' : 'are'
  const afterwards = versions === 1 ? 'It can’t be brought back.' : 'They can’t be brought back.'

  return `${counted(versions)} older ${older} of ${things} ${verb} deleted now. ${afterwards}`
}
