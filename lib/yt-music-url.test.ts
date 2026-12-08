import { describe, expect, test } from 'bun:test'
import { isYTMusicUrl, videoSiteUrl } from './yt-music-url'

describe('videoSiteUrl', () => {
  test('a song keeps its video id on the video site', () => {
    expect(videoSiteUrl('https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=RDAMVMdQw4w9WgXcQ')).toBe(
      'https://m.youtube.com/watch?v=dQw4w9WgXcQ&list=RDAMVMdQw4w9WgXcQ',
    )
  })

  test('a playlist keeps its list id', () => {
    expect(videoSiteUrl('https://music.youtube.com/playlist?list=OLAK5uy_k')).toBe(
      'https://m.youtube.com/playlist?list=OLAK5uy_k',
    )
  })

  test("the music app's own furniture lands on the video home", () => {
    // /explore, /library and /search belong to the music shell; the video site
    // has no counterpart, so its home beats a 404.
    for (const path of ['/explore', '/library', '/search?q=daft+punk', '/browse/FEmusic_liked_videos']) {
      expect(videoSiteUrl(`https://music.youtube.com${path}`)).toBe('https://m.youtube.com/')
    }
  })

  test('the home is a parameter so the desktop build can ask for www', () => {
    expect(videoSiteUrl('https://music.youtube.com/watch?v=abc', 'https://www.youtube.com')).toBe(
      'https://www.youtube.com/watch?v=abc',
    )
  })

  test('anything that is not the music site is returned untouched', () => {
    for (const url of [
      'https://m.youtube.com/watch?v=abc',
      'https://www.youtube.com/playlist?list=PL1',
      'https://example.com/music.youtube.com/watch?v=abc',
      'not a url',
    ]) {
      expect(videoSiteUrl(url)).toBe(url)
    }
  })
})

describe('isYTMusicUrl', () => {
  test('matches the music host only', () => {
    expect(isYTMusicUrl('https://music.youtube.com/watch?v=abc')).toBe(true)
    expect(isYTMusicUrl('https://m.youtube.com/watch?v=abc')).toBe(false)
    expect(isYTMusicUrl(undefined)).toBe(false)
    expect(isYTMusicUrl('')).toBe(false)
  })
})
