import { describe, expect, test } from 'bun:test'
import { gestureHintDue, hintLines, hintStageFor, shouldResetHints, shouldShowGestureHints } from './gesture-hints'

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

/*
 * Two showings, two lessons. The card used to spend both of them on the two
 * swipes, so the gestures the player gained later were never mentioned to
 * anybody who had already opened a video twice.
 */
describe('what each showing teaches', () => {
  const win = { NouTubeStrings: {} } as unknown as Window

  test('the first showing is the way in and out of fullscreen', () => {
    expect(hintStageFor(0)).toBe('navigation')
    expect(hintLines(win, 'navigation')).toEqual(['↑ Swipe up for fullscreen', '↓ Swipe down to leave fullscreen'])
  })

  test('the second is what the player can do', () => {
    expect(hintStageFor(1)).toBe('player')
    expect(hintLines(win, 'player')).toHaveLength(3)
    expect(hintLines(win, 'player')[0]).toContain('scrub')
  })

  test('there is no third card', () => {
    expect(hintStageFor(2)).toBeUndefined()
  })

  test('the app supplies the words when it has them', () => {
    const localised = { NouTubeStrings: { dragScrub: 'Ziehen zum Spulen' } } as unknown as Window
    expect(hintLines(localised, 'player')[0]).toBe('↔ Ziehen zum Spulen')
  })
})

/*
 * A lesson for a gesture the player will not perform is worse than no lesson: it
 * teaches a movement that ends in nothing, and it spends one of the two cards.
 */
describe('a card only teaches what is switched on', () => {
  const pageWith = (settings: Record<string, unknown>) =>
    ({ NouTubeStrings: {}, NouTube: { getSettings: () => settings } }) as unknown as Window

  test('the scrub line goes when the scrub is off, and the others stay', () => {
    const lines = hintLines(pageWith({ gestureScrub: false }), 'player')
    expect(lines).toHaveLength(2)
    expect(lines.join(' ')).not.toContain('scrub')
    expect(lines[0]).toContain('Double tap')
  })

  test('both fullscreen swipes go together, since they are one switch', () => {
    expect(hintLines(pageWith({ gestureFullscreenSwipe: false }), 'navigation')).toEqual([])
  })

  test('with every player gesture off there is nothing left to show', () => {
    const lines = hintLines(
      pageWith({ gestureScrub: false, gestureDoubleTapSeek: false, gestureHoldSpeed: false }),
      'player',
    )
    expect(lines).toEqual([])
  })

  test('the master switch empties every card', () => {
    const off = pageWith({ playerGestures: false })
    expect(hintLines(off, 'player')).toEqual([])
    expect(hintLines(off, 'navigation')).toEqual([])
  })
})

describe('shouldResetHints', () => {
  test('a fresh bump clears the count once', () => {
    expect(shouldResetHints(0, 1000)).toBe(true)
    expect(shouldResetHints(1000, 1000)).toBe(false)
  })

  test('nothing was ever bumped', () => {
    expect(shouldResetHints(0, 0)).toBe(false)
  })

  test('an older stamp arriving late does not undo a reset already applied', () => {
    expect(shouldResetHints(2000, 1000)).toBe(false)
  })
})
