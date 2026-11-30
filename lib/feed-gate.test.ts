import { describe, expect, test } from 'bun:test'
import { feedGateReason } from './feed-gate'

describe('feedGateReason', () => {
  test('says nothing while the feed has items', () => {
    expect(feedGateReason({ empty: false, signedIn: false })).toBe(null)
    expect(feedGateReason({})).toBe(null)
  })

  test('the cookie sheet is the first thing worth answering', () => {
    expect(feedGateReason({ consent: true, empty: true, signedIn: false })).toBe('consent')
  })

  test('a signed-out shell is never blamed on history', () => {
    // YouTube shows its "watch history is off" card to a signed-out session too.
    expect(feedGateReason({ empty: true, signedIn: false, historyNudge: true })).toBe('signed-out')
  })

  test('history is named only when the page says so and the session is signed in', () => {
    expect(feedGateReason({ empty: true, signedIn: true, historyNudge: true })).toBe('history')
  })

  test('an empty feed with no explanation stays unexplained', () => {
    expect(feedGateReason({ empty: true, signedIn: null })).toBe('empty')
    expect(feedGateReason({ empty: true, signedIn: true })).toBe('empty')
  })

  test('a dismissed card stays dismissed, even when the page changes', () => {
    expect(feedGateReason({ empty: true, signedIn: false, dismissed: true })).toBe(null)
  })
})
