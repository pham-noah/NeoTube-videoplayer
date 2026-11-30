import { describe, expect, test } from 'bun:test'
import { MAX_WATCH_MARKS, feedMarkFor, toWatchMarks } from './watch-marks'

const entries = [
  { url: 'https://m.youtube.com/watch?v=aaa', current: 300, duration: 600 },
  { url: 'https://m.youtube.com/watch?v=bbb&list=PL1', current: 600, duration: 600 },
  { url: 'https://m.youtube.com/watch?v=ccc', current: 0, duration: 600 },
  { url: 'https://m.youtube.com/@someone', current: 100, duration: 600 },
  { url: 'https://m.youtube.com/watch?v=aaa', current: 10, duration: 600 },
]

describe('toWatchMarks', () => {
  test('keyed by video id, because that is all a thumbnail link carries', () => {
    const marks = toWatchMarks(entries)
    expect(marks.aaa).toEqual({ current: 300, duration: 600 })
    expect(marks.bbb).toEqual({ current: 600, duration: 600 })
  })

  test('the newest visit wins over a later, older duplicate', () => {
    expect(toWatchMarks(entries).aaa!.current).toBe(300)
  })

  test('a page with no video id, or no duration, is not a mark', () => {
    const marks = toWatchMarks(entries)
    expect(marks['']).toBeUndefined()
    expect(Object.keys(marks)).toHaveLength(3)
  })

  test('the map is capped, because it is shipped into every page', () => {
    const many = Array.from({ length: MAX_WATCH_MARKS + 50 }, (_, index) => ({
      url: `https://m.youtube.com/watch?v=v${index}`,
      current: 60,
      duration: 600,
    }))
    expect(Object.keys(toWatchMarks(many))).toHaveLength(MAX_WATCH_MARKS)
  })
})

describe('feedMarkFor', () => {
  test('half-watched is a bar at the right place', () => {
    expect(feedMarkFor({ current: 300, duration: 600 })).toEqual({ kind: 'progress', percent: 50 })
  })

  test('finished is done', () => {
    expect(feedMarkFor({ current: 598, duration: 600 })).toEqual({ kind: 'done' })
  })

  test('barely started is neither, so the row is left alone', () => {
    expect(feedMarkFor({ current: 2, duration: 600 })).toBeNull()
    expect(feedMarkFor(undefined)).toBeNull()
  })
})
