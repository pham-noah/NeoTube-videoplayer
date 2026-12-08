import { describe, expect, it } from 'bun:test'
import { SLEEP_FADE_MS, createSleepFade, type SleepFadeTimers } from './sleep-fade'

/*
 * A clock that only moves when the test says so, so a twenty-second ramp can be
 * checked in the middle and at the end without waiting for either.
 */
function fakeTimers(start = 1_000_000) {
  let now = start
  let nextId = 0
  const timeouts = new Map<number, { at: number; fn: () => void }>()
  const intervals = new Map<number, { every: number; at: number; fn: () => void }>()

  const timers: SleepFadeTimers = {
    now: () => now,
    setTimeout: (fn, ms) => {
      const id = ++nextId
      timeouts.set(id, { at: now + ms, fn })
      return id
    },
    clearTimeout: (handle) => {
      timeouts.delete(handle as number)
    },
    setInterval: (fn, ms) => {
      const id = ++nextId
      intervals.set(id, { every: ms, at: now + ms, fn })
      return id
    },
    clearInterval: (handle) => {
      intervals.delete(handle as number)
    },
  }

  const advance = (ms: number) => {
    const target = now + ms
    // Every due callback in order, including intervals that come due again
    // inside the window.
    for (;;) {
      let dueAt = Number.POSITIVE_INFINITY
      for (const entry of timeouts.values()) dueAt = Math.min(dueAt, entry.at)
      for (const entry of intervals.values()) dueAt = Math.min(dueAt, entry.at)
      if (dueAt > target) break
      now = Math.max(now, dueAt)
      for (const [id, entry] of [...timeouts]) {
        if (entry.at <= now) {
          timeouts.delete(id)
          entry.fn()
        }
      }
      for (const [id, entry] of [...intervals]) {
        if (entry.at <= now) {
          entry.at = now + entry.every
          entry.fn()
          // A callback that cleared its own interval is gone from the map.
          if (!intervals.has(id)) continue
        }
      }
    }
    now = target
  }

  return { timers, advance, now: () => now }
}

describe('sleep timer fade', () => {
  it('leaves the volume alone until the last twenty seconds', () => {
    const clock = fakeTimers()
    const video = { volume: 0.8 }
    const fade = createSleepFade(() => video, clock.timers)

    fade.apply(clock.now() + 60_000)
    clock.advance(60_000 - SLEEP_FADE_MS - 1_000)
    expect(video.volume).toBe(0.8)

    clock.advance(1_000)
    expect(video.volume).toBeLessThanOrEqual(0.8)
    expect(video.volume).toBeGreaterThan(0.7)
  })

  it('walks the volume down to nothing exactly at the deadline', () => {
    const clock = fakeTimers()
    const video = { volume: 1 }
    const fade = createSleepFade(() => video, clock.timers)

    fade.apply(clock.now() + SLEEP_FADE_MS)
    clock.advance(SLEEP_FADE_MS / 2)
    expect(video.volume).toBeGreaterThan(0.4)
    expect(video.volume).toBeLessThan(0.6)

    clock.advance(SLEEP_FADE_MS / 2)
    expect(video.volume).toBe(0)
  })

  it('fades from where the person set the volume, not from full', () => {
    const clock = fakeTimers()
    const video = { volume: 0.3 }
    const fade = createSleepFade(() => video, clock.timers)

    fade.apply(clock.now() + SLEEP_FADE_MS)
    clock.advance(SLEEP_FADE_MS)
    expect(video.volume).toBe(0)
    expect(fade.baseline()).toBe(0.3)
  })

  it('hands the volume back when the timer is cleared', () => {
    const clock = fakeTimers()
    const video = { volume: 0.7 }
    const fade = createSleepFade(() => video, clock.timers)

    fade.apply(clock.now() + SLEEP_FADE_MS)
    clock.advance(10_000)
    expect(video.volume).toBeLessThan(0.7)

    fade.apply(null)
    expect(video.volume).toBe(0.7)
  })

  it('fades over what is left when the timer is already inside the ramp', () => {
    const clock = fakeTimers()
    const video = { volume: 1 }
    const fade = createSleepFade(() => video, clock.timers)

    fade.apply(clock.now() + 30_000)
    expect(video.volume).toBe(1)
    clock.advance(30_000)
    expect(video.volume).toBe(0)
  })

  it('restores the level when playback starts again after the pause', () => {
    const clock = fakeTimers()
    const video = { volume: 1 }
    const fade = createSleepFade(() => video, clock.timers)

    fade.apply(clock.now() + SLEEP_FADE_MS)
    clock.advance(SLEEP_FADE_MS)
    expect(video.volume).toBe(0)

    fade.resume()
    expect(video.volume).toBe(1)
  })

  it('does not touch a video that is already silent, or one that is gone', () => {
    const clock = fakeTimers()
    const muted = { volume: 1, muted: true }
    const fade = createSleepFade(() => muted, clock.timers)
    fade.apply(clock.now() + SLEEP_FADE_MS)
    clock.advance(SLEEP_FADE_MS)
    expect(muted.volume).toBe(1)

    let video: { volume: number } | null = null
    const missing = createSleepFade(() => video, clock.timers)
    missing.apply(clock.now() + SLEEP_FADE_MS)
    clock.advance(SLEEP_FADE_MS)
    video = { volume: 1 }
    clock.advance(SLEEP_FADE_MS)
    expect(video.volume).toBe(1)
  })

  it('ignores a deadline that has already passed', () => {
    const clock = fakeTimers()
    const video = { volume: 1 }
    const fade = createSleepFade(() => video, clock.timers)
    fade.apply(clock.now() - 5_000)
    clock.advance(SLEEP_FADE_MS)
    expect(video.volume).toBe(1)
  })
})
