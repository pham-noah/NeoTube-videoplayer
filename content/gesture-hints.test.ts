import { describe, expect, test } from 'bun:test'
import { gestureHintDue, shouldShowGestureHints } from './gesture-hints'

describe('shouldShowGestureHints', () => {
  test('a first Android watch page gets the hint', () => {
    expect(shouldShowGestureHints(0, true, '/watch')).toBe(true)
  })

  test('it shows twice and then stops', () => {
    expect(shouldShowGestureHints(1, true, '/watch')).toBe(true)
    expect(shouldShowGestureHints(2, true, '/watch')).toBe(false)
    expect(shouldShowGestureHints(5, true, '/watch')).toBe(false)
  })

  test('nowhere but a watch page: Shorts swipes mean something else', () => {
    expect(shouldShowGestureHints(0, true, '/shorts/abc')).toBe(false)
    expect(shouldShowGestureHints(0, true, '/feed/subscriptions')).toBe(false)
    expect(shouldShowGestureHints(0, true, '/')).toBe(false)
  })

  test('the gestures are Android only', () => {
    expect(shouldShowGestureHints(0, false, '/watch')).toBe(false)
  })
})

describe('the hint reaches the video, not just the first page', () => {
  test('shows when a watch page is opened inside the feed', () => {
    // The webview loads the feed and navigates to the video afterwards, so a
    // decision taken once at script load never reached the player at all.
    expect(gestureHintDue(0, true, '/watch', false)).toBe(true)
  })

  test('does not show twice in one session when the next video opens', () => {
    expect(gestureHintDue(1, true, '/watch', true)).toBe(false)
  })

  test('still stays away from shorts, from desktop and beyond the second show', () => {
    expect(gestureHintDue(0, true, '/shorts/abc', false)).toBe(false)
    expect(gestureHintDue(0, false, '/watch', false)).toBe(false)
    expect(gestureHintDue(2, true, '/watch', false)).toBe(false)
  })
})
