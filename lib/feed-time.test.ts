import { describe, expect, it } from 'bun:test'

import { feedTimestamp } from './feed-time'

describe('feed timestamps survive a restart', () => {
  it('reads a Date as its milliseconds', () => {
    const date = new Date('2026-03-16T12:00:00.000Z')
    expect(feedTimestamp(date)).toBe(date.valueOf())
  })

  it('reads the ISO string the store hands back after a reload', () => {
    // MMKV stores JSON, so a Date comes back as text: `new Date(...).valueOf()`
    // would have been compared against a number and quietly said "not newer".
    const stored = '2026-03-16T12:00:00.000Z'
    expect(feedTimestamp(stored)).toBe(Date.parse(stored))
    expect(feedTimestamp(stored) > Date.parse('2026-03-15T00:00:00.000Z')).toBe(true)
  })

  it('reads a raw timestamp', () => {
    expect(feedTimestamp(1_742_000_000_000)).toBe(1_742_000_000_000)
  })

  it('answers zero for anything unusable, so one bad row cannot outrank the rest', () => {
    expect(feedTimestamp(undefined)).toBe(0)
    expect(feedTimestamp(null)).toBe(0)
    expect(feedTimestamp('')).toBe(0)
    expect(feedTimestamp('not a date')).toBe(0)
    expect(feedTimestamp(Number.NaN)).toBe(0)
    expect(feedTimestamp(Number.POSITIVE_INFINITY)).toBe(0)
  })
})
