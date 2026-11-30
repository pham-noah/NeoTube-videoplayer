import { describe, expect, test } from 'bun:test'

import { getVideoIdFromUrl } from './video-id'

describe('getVideoIdFromUrl', () => {
  test('reads the id out of a full watch url', () => {
    expect(getVideoIdFromUrl('https://www.youtube.com/watch?v=WWjDHX-s-vc')).toBe('WWjDHX-s-vc')
    expect(getVideoIdFromUrl('https://m.youtube.com/watch?v=WWjDHX-s-vc&pp=abc')).toBe('WWjDHX-s-vc')
  })

  test('reads it out of the relative href the feed rows actually carry', () => {
    // Live mobile rows: href="/watch?v=rFZHOHl-L8A&pp=ygUEbG9madIHCQkQCAGHKiGM7w%3D%3D"
    expect(getVideoIdFromUrl('/watch?v=rFZHOHl-L8A&pp=ygUEbG9madIHCQkQCAGHKiGM7w%3D%3D')).toBe('rFZHOHl-L8A')
    expect(getVideoIdFromUrl('/watch?v=WWjDHX-s-vc&t=30s')).toBe('WWjDHX-s-vc')
  })

  test('answers nothing when there is no id to read', () => {
    expect(getVideoIdFromUrl('')).toBe('')
    expect(getVideoIdFromUrl('/shorts/rFZHOHl-L8A')).toBe('')
    expect(getVideoIdFromUrl('/results?search_query=lofi')).toBe('')
  })
})
