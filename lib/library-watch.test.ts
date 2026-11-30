import { describe, expect, test } from 'bun:test'
import { buildProgressIndex, countWatchStates, matchesWatchFilter, watchStateOf } from './library-watch'

const index = buildProgressIndex([
  { url: 'https://m.youtube.com/watch?v=aaa&t=115s', current: 300, duration: 600 },
  { url: 'https://m.youtube.com/watch?v=bbb', current: 600, duration: 600 },
  { url: 'https://m.youtube.com/watch?v=ccc', current: 2, duration: 600 },
])

describe('watchStateOf', () => {
  test('a video stopped halfway is in progress', () => {
    expect(watchStateOf('https://m.youtube.com/watch?v=aaa', index)).toBe('watching')
  })

  test('the same video from another spelling is the same video', () => {
    expect(watchStateOf('https://youtu.be/aaa', index)).toBe('watching')
    expect(watchStateOf('https://www.youtube.com/watch?v=aaa&list=PL1', index)).toBe('watching')
  })

  test('a video played to the end is watched', () => {
    expect(watchStateOf('https://m.youtube.com/watch?v=bbb', index)).toBe('watched')
  })

  test('closed after two seconds it stays on offer rather than being filed as seen', () => {
    expect(watchStateOf('https://m.youtube.com/watch?v=ccc', index)).toBe('unwatched')
  })

  test('a video with no history at all is unwatched', () => {
    expect(watchStateOf('https://m.youtube.com/watch?v=zzz', index)).toBe('unwatched')
  })

  test('the further visit wins, whatever order the entries arrive in', () => {
    const reordered = buildProgressIndex([
      { url: 'https://m.youtube.com/watch?v=ddd', current: 100, duration: 600 },
      { url: 'https://m.youtube.com/watch?v=ddd', current: 592, duration: 600 },
    ])
    expect(watchStateOf('https://m.youtube.com/watch?v=ddd', reordered)).toBe('watched')
  })
})

describe('countWatchStates', () => {
  test('every entry lands in exactly one column', () => {
    const counts = countWatchStates(
      ['https://m.youtube.com/watch?v=aaa', 'https://m.youtube.com/watch?v=bbb', 'https://m.youtube.com/watch?v=zzz'],
      index,
    )
    expect(counts).toEqual({ unwatched: 1, watching: 1, watched: 1 })
  })

  test('an empty library counts zeroes, not undefined', () => {
    expect(countWatchStates([], index)).toEqual({ unwatched: 0, watching: 0, watched: 0 })
  })
})

describe('matchesWatchFilter', () => {
  test('all keeps everything, the others keep only their own', () => {
    const a = 'https://m.youtube.com/watch?v=aaa'
    const b = 'https://m.youtube.com/watch?v=bbb'
    expect(matchesWatchFilter(a, 'all', index)).toBe(true)
    expect(matchesWatchFilter(a, 'watching', index)).toBe(true)
    expect(matchesWatchFilter(b, 'watching', index)).toBe(false)
    expect(matchesWatchFilter(b, 'unwatched', index)).toBe(false)
  })
})
