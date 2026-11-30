import { describe, expect, test } from 'bun:test'
import {
  END_MARGIN_SECONDS,
  formatTime,
  isUnfinished,
  progressPercent,
  remainingSeconds,
  resumeUrl,
  unfinished,
} from './watch-progress'

describe('unfinished', () => {
  test('a video never started is not worth resuming', () => {
    expect(isUnfinished({ current: 0, duration: 600 })).toBe(false)
  })

  test('a video watched to the credits is finished', () => {
    expect(isUnfinished({ current: 600 - END_MARGIN_SECONDS, duration: 600 })).toBe(false)
    expect(isUnfinished({ current: 599, duration: 600 })).toBe(false)
  })

  test('a video stopped in the middle is unfinished', () => {
    expect(isUnfinished({ current: 300, duration: 600 })).toBe(true)
  })

  test('an entry with no duration cannot be unfinished', () => {
    expect(isUnfinished({ current: 300, duration: 0 })).toBe(false)
  })

  test('keeps the order it was given and clips to the limit', () => {
    const entries = [
      { id: 'a', current: 10, duration: 600 },
      { id: 'b', current: 0, duration: 600 },
      { id: 'c', current: 500, duration: 600 },
      { id: 'd', current: 20, duration: 600 },
    ]
    expect(unfinished(entries, 2).map((x) => x.id)).toEqual(['a', 'c'])
  })

  test('the same video is offered once, however many times it was opened', () => {
    const entries = [
      { id: 'a', url: 'https://youtu.be/x', current: 100, duration: 600 },
      { id: 'b', url: 'https://youtu.be/x', current: 400, duration: 600 },
      { id: 'c', url: 'https://youtu.be/y', current: 100, duration: 600 },
    ]
    expect(unfinished(entries).map((x) => x.id)).toEqual(['a', 'c'])
  })
})

describe('resumeUrl', () => {
  test('rewinds a few seconds before the stop', () => {
    expect(resumeUrl('https://m.youtube.com/watch?v=abc', { current: 300, duration: 600 })).toContain('t=295s')
  })

  test('a finished video starts over rather than replaying the credits', () => {
    expect(resumeUrl('https://m.youtube.com/watch?v=abc', { current: 598, duration: 600 })).toBe(
      'https://m.youtube.com/watch?v=abc',
    )
  })

  test('the first few seconds are not worth a rewind', () => {
    expect(resumeUrl('https://m.youtube.com/watch?v=abc', { current: 3, duration: 600 })).toBe(
      'https://m.youtube.com/watch?v=abc',
    )
  })
})

describe('progress numbers', () => {
  test('remaining seconds never go negative', () => {
    expect(remainingSeconds({ current: 700, duration: 600 })).toBe(0)
    expect(remainingSeconds({ current: 120, duration: 600 })).toBe(480)
  })

  test('percent stays inside 0..100 and survives a zero duration', () => {
    expect(progressPercent({ current: 300, duration: 600 })).toBe(50)
    expect(progressPercent({ current: 0, duration: 0 })).toBe(0)
    expect(progressPercent({ current: 900, duration: 600 })).toBe(100)
    // A stored entry without a position must not turn into a NaN width.
    expect(progressPercent({ current: Number.NaN, duration: 600 })).toBe(0)
    expect(progressPercent({ current: 'nonsense' as unknown as number, duration: 600 })).toBe(0)
  })

  test('times read as minutes and seconds, and grow a hours field only when there is one', () => {
    expect(formatTime(0)).toBe('0:00')
    expect(formatTime(9)).toBe('0:09')
    expect(formatTime(724)).toBe('12:04')
    expect(formatTime(3730)).toBe('1:02:10')
  })

  test('a missing or negative time is zero, not NaN', () => {
    expect(formatTime(NaN)).toBe('0:00')
    expect(formatTime(-5)).toBe('0:00')
  })
})
