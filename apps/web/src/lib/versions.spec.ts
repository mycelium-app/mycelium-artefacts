import { describe, expect, it } from 'vitest'

import type { VersionRule } from './wire'
import { deletedText, keptText, keepsAtLeast, ruleLabel, titleOf } from './versions'

describe('keepsAtLeast', () => {
  it('is true for all versions, for the same rule, and for a looser rule of the same kind', () => {
    expect(keepsAtLeast('all', 'newest_20')).toBe(true)
    expect(keepsAtLeast('all', 'all')).toBe(true)
    expect(keepsAtLeast('days_7', 'days_7')).toBe(true)
    expect(keepsAtLeast('newest_20', 'newest_20')).toBe(true)
    expect(keepsAtLeast('days_7', 'days_3')).toBe(true)
    expect(keepsAtLeast('days_30', 'days_7')).toBe(true)
    expect(keepsAtLeast('newest_50', 'newest_20')).toBe(true)
  })

  it('is false for a stricter rule, and for a rule of another kind', () => {
    expect(keepsAtLeast('days_3', 'days_7')).toBe(false)
    expect(keepsAtLeast('newest_20', 'newest_50')).toBe(false)
    expect(keepsAtLeast('days_3', 'newest_20')).toBe(false)
    expect(keepsAtLeast('newest_50', 'days_30')).toBe(false)
    expect(keepsAtLeast('days_3', 'all')).toBe(false)
  })
})

describe('the words of a rule', () => {
  it('names the rule, the button and the question', () => {
    const rules: VersionRule[] = ['all', 'days_3', 'days_30', 'newest_20']

    expect(rules.map(ruleLabel)).toEqual(['All versions', 'Last 3 days', 'Last 30 days', 'Newest 20'])
    expect(rules.map(keptText)).toEqual([
      'Keep all versions',
      'Keep last 3 days',
      'Keep last 30 days',
      'Keep newest 20',
    ])
    expect(rules.map(titleOf)).toEqual([
      'Keep every version?',
      'Keep only the last 3 days of versions?',
      'Keep only the last 30 days of versions?',
      'Keep only the newest 20 versions?',
    ])
  })

  it('counts what is deleted, for everything at once and for one item', () => {
    expect(deletedText(2430, 18, 'settings')).toBe(
      '2,430 older versions of 18 artefacts and pages are deleted now. They can’t be brought back.',
    )
    expect(deletedText(1, 1, 'settings')).toBe(
      '1 older version of 1 artefact or page is deleted now. It can’t be brought back.',
    )
    expect(deletedText(12, 1, 'artefact')).toBe(
      '12 older versions of this artefact are deleted now. They can’t be brought back.',
    )
    expect(deletedText(1, 1, 'page')).toBe(
      '1 older version of this page is deleted now. It can’t be brought back.',
    )
  })
})
