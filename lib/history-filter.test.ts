import { describe, expect, test } from 'bun:test'
import { filterHomeHistory } from './history-filter'

const yt = (title: string, extra: Record<string, unknown> = {}) => ({
  url: 'https://m.youtube.com/watch?v=aaaaaaaaaaa',
  title,
  current: 0,
  duration: 300,
  ...extra,
})

const music = (title: string, extra: Record<string, unknown> = {}) => ({
  url: 'https://music.youtube.com/watch?v=bbbbbbbbbbb',
  title,
  current: 120,
  duration: 300,
  ...extra,
})

describe('filterHomeHistory', () => {
  test('each home lists only its own entries', () => {
    const items = [yt('Video'), music('Song')]
    expect(filterHomeHistory(items, 'yt').map((x) => x.title)).toEqual(['Video'])
    expect(filterHomeHistory(items, 'yt-music').map((x) => x.title)).toEqual(['Song'])
  })

  test('the music tab hides what was never played', () => {
    const items = [music('Played'), music('Skipped', { current: 0 }), music('Glanced at', { current: 1.4 })]
    expect(filterHomeHistory(items, 'yt-music').map((x) => x.title)).toEqual(['Played'])
  })

  test('the video site keeps entries recorded on open', () => {
    // Opening a video is the event there; it is written at zero seconds.
    expect(filterHomeHistory([yt('Opened', { current: 0 })], 'yt')).toHaveLength(1)
  })

  test('a short track counts once it is past half of itself', () => {
    const items = [music('Short', { current: 3, duration: 6 }), music('Earlier', { current: 2, duration: 6 })]
    expect(filterHomeHistory(items, 'yt-music').map((x) => x.title)).toEqual(['Short'])
  })

  test('search narrows the list, ignoring case and padding', () => {
    const items = [music('Blue Monday'), music('Blue Tuesday')]
    expect(filterHomeHistory(items, 'yt-music', '  tuesday ').map((x) => x.title)).toEqual(['Blue Tuesday'])
  })

  test('an entry without a url belongs to no home', () => {
    expect(filterHomeHistory([{ title: 'Orphan', current: 100 }], 'yt-music')).toHaveLength(0)
  })

  test('a broken title does not throw the sheet out', () => {
    const items = [music(null as unknown as string)]
    expect(() => filterHomeHistory(items, 'yt-music', 'blue')).not.toThrow()
    expect(filterHomeHistory(items, 'yt-music', 'blue')).toHaveLength(0)
  })
})
