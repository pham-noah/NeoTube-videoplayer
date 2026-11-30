import { describe, expect, test } from 'bun:test'
import { getPageType } from './page-type'

describe('getPageType', () => {
  test('classifies the urls the library actually holds', () => {
    expect(getPageType('https://www.youtube.com/watch?v=abc')).toEqual({
      home: 'yt',
      type: 'watch',
      canStar: true,
    })
    expect(getPageType('https://m.youtube.com/shorts/abc')?.type).toBe('shorts')
    expect(getPageType('https://music.youtube.com/watch?v=abc')?.home).toBe('yt-music')
    expect(getPageType('https://www.youtube.com/@someone')?.type).toBe('channel')
    expect(getPageType('https://www.youtube.com/c/legacy')?.type).toBe('channel')
    expect(getPageType('https://www.youtube.com/results?search_query=x')?.type).toBe('results')
  })

  test('remembers an answer without changing it', () => {
    const url = 'https://www.youtube.com/playlist?list=PL1'
    const first = getPageType(url)
    expect(getPageType(url)).toBe(first)
    expect(getPageType(url)).toEqual({ home: 'yt', type: 'playlist', canStar: true })
  })

  test('returns nothing for urls it cannot read, and does not throw', () => {
    expect(getPageType('')).toBeUndefined()
    expect(getPageType('not a url')).toBeUndefined()
    expect(getPageType('https://example.com/watch?v=abc')).toBeUndefined()
  })
})
