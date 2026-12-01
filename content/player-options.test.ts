import { describe, expect, test } from 'bun:test'
import { playerOptions, type PlayerOptions } from './player-options'

const ALL_ON: PlayerOptions = {
  gestures: true,
  fullscreenSwipe: true,
  doubleTapSeek: true,
  scrub: true,
  edgeLevels: true,
  holdSpeed: true,
  chapters: true,
  hints: true,
  hintsResetAt: 0,
}

const page = (settings?: Record<string, unknown>, stored?: unknown) =>
  ({
    NouTube: settings ? { getSettings: () => settings } : undefined,
    localStorage: {
      getItem: (key: string) => (key !== 'nou:settings' || stored === undefined ? null : JSON.stringify(stored)),
    },
  }) as unknown as Window

describe('playerOptions', () => {
  test('an install that never touched the switches gets every gesture', () => {
    expect(playerOptions(page())).toEqual(ALL_ON)
  })

  test('the master switch takes the gestures with it but not the chapter row', () => {
    const options = playerOptions(page({ playerGestures: false }))
    expect(options.gestures).toBe(false)
    expect(options.fullscreenSwipe).toBe(false)
    expect(options.doubleTapSeek).toBe(false)
    expect(options.scrub).toBe(false)
    expect(options.edgeLevels).toBe(false)
    expect(options.holdSpeed).toBe(false)
    expect(options.hints).toBe(false)
    // The chapter row is a panel feature, not a gesture: it keeps working.
    expect(options.chapters).toBe(true)
  })

  test('one switch off leaves the others alone', () => {
    expect(playerOptions(page({ gestureScrub: false }))).toEqual({ ...ALL_ON, scrub: false })
    expect(playerOptions(page({ gestureFullscreenSwipe: false }))).toEqual({ ...ALL_ON, fullscreenSwipe: false })
    expect(playerOptions(page({ watchChapters: false }))).toEqual({ ...ALL_ON, chapters: false })
    expect(playerOptions(page({ gestureHints: false }))).toEqual({ ...ALL_ON, hints: false })
  })

  test('the hint reset stamp comes through, and an unset one is zero', () => {
    expect(playerOptions(page({ gestureHintsResetAt: 1730000000000 })).hintsResetAt).toBe(1730000000000)
    expect(playerOptions(page({ gestureHintsResetAt: 'later' })).hintsResetAt).toBe(0)
  })

  test('a value that is not a boolean counts as on', () => {
    expect(playerOptions(page({ playerGestures: 'false', gestureScrub: 0 }))).toEqual(ALL_ON)
  })

  test('the stored settings answer when the bridge is not there yet', () => {
    expect(playerOptions(page(undefined, { gestureHoldSpeed: false }))).toEqual({ ...ALL_ON, holdSpeed: false })
  })

  test('a broken stored value cannot switch a gesture off by accident', () => {
    const broken = { NouTube: undefined, localStorage: { getItem: () => '{not json' } } as unknown as Window
    expect(playerOptions(broken)).toEqual(ALL_ON)
  })
})
