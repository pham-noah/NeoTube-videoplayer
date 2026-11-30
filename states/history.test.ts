import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { history$, snapshotEntry, type History } from './history'
import { settings$ } from './settings'

afterEach(() => settings$.keepHistory.set(true))

const add = (videoId: string, extra: Record<string, unknown> = {}) =>
  history$.addHistory({
    videoId,
    url: `https://www.youtube.com/watch?v=${videoId}`,
    title: videoId,
    current: 10,
    duration: 600,
    ...extra,
  })

const addMusic = (videoId: string, extra: Record<string, unknown> = {}) =>
  add(videoId, { url: `https://music.youtube.com/watch?v=${videoId}`, ...extra })

describe('addHistory', () => {
  beforeEach(() => {
    history$.bookmarks.set([])
  })

  it('updates the newest entry in place', () => {
    add('a')
    add('a', { current: 42 })
    expect(history$.bookmarks.get().length).toBe(1)
    expect(history$.bookmarks[0].current.get()).toBe(42)
  })

  it('moves a rewatched video back to the top instead of duplicating it', () => {
    add('a')
    add('b')
    add('a', { current: 99 })
    const bookmarks = history$.bookmarks.get()
    expect(bookmarks.map((x) => x.videoId)).toEqual(['a', 'b'])
    expect(bookmarks[0].current).toBe(99)
  })

  it('keeps the id of the entry it moves', () => {
    add('a')
    const id = history$.bookmarks[0].id.get()
    add('b')
    add('a')
    expect(history$.bookmarks[0].id.get()).toBe(id)
  })

  it('keeps fields the new payload omits', () => {
    add('a', { thumbnail: 'https://i.ytimg.com/a.jpg' })
    add('b')
    add('a', { title: undefined })
    expect(history$.bookmarks[0].thumbnail.get()).toBe('https://i.ytimg.com/a.jpg')
    expect(history$.bookmarks[0].title.get()).toBe('a')
  })

  it('counts unique urls', () => {
    add('a')
    add('b')
    expect(history$.size()).toBe(2)
  })

  it('does not add or update history while recording is disabled', () => {
    add('a', { current: 42 })
    const before = history$.bookmarks.get()
    settings$.keepHistory.set(false)
    add('b')
    add('a', { current: 100 })
    expect(history$.bookmarks.get()).toEqual(before)
    settings$.keepHistory.set(true)
    add('b')
    expect(history$.bookmarks.get().map((x) => x.videoId)).toEqual(['b', 'a'])
  })
})

describe('addHistory across homes', () => {
  beforeEach(() => {
    history$.bookmarks.set([])
  })

  it('keeps the same video watched on both homes as two entries', () => {
    add('a')
    addMusic('a')
    const bookmarks = history$.bookmarks.get()
    expect(bookmarks.length).toBe(2)
    expect(bookmarks.map((x) => x.url)).toEqual([
      'https://music.youtube.com/watch?v=a',
      'https://www.youtube.com/watch?v=a',
    ])
  })

  it('does not move the YouTube entry when the music one is updated', () => {
    add('a')
    addMusic('a')
    add('b')
    addMusic('a', { current: 55 })
    const bookmarks = history$.bookmarks.get()
    expect(bookmarks.map((x) => x.url)).toEqual([
      'https://music.youtube.com/watch?v=a',
      'https://www.youtube.com/watch?v=b',
      'https://www.youtube.com/watch?v=a',
    ])
    expect(bookmarks[0].current).toBe(55)
    expect(bookmarks[2].current).toBe(10)
  })

  it('holds a played music row where it is until the replay has played', () => {
    addMusic('a', { current: 120, duration: 300 })
    addMusic('b', { current: 60, duration: 300 })
    history$.bookmarks[1].updatedAt.set(1)
    addMusic('a', { current: 0.4, duration: 300 })
    // Not re-dated to the top of a list of what was played, and not walked
    // back under the played mark the music list filters on: either one takes
    // the row out of the list while the track is on.
    const bookmarks = history$.bookmarks.get()
    expect(bookmarks.map((x) => x.videoId)).toEqual(['b', 'a'])
    expect(bookmarks[1].current).toBe(120)
    expect(bookmarks[1].updatedAt).toBe(1)
  })

  it('lets the replay take the row over once it has played', () => {
    addMusic('a', { current: 120, duration: 300 })
    addMusic('b', { current: 60, duration: 300 })
    addMusic('a', { current: 6, duration: 300 })
    const bookmarks = history$.bookmarks.get()
    expect(bookmarks.map((x) => x.videoId)).toEqual(['a', 'b'])
    expect(bookmarks[0].current).toBe(6)
  })

  it('a video keeps recording from the first tick of a rewatch', () => {
    add('a', { current: 300, duration: 600 })
    add('b')
    add('a', { current: 0, duration: 600 })
    expect(history$.bookmarks[0].videoId.get()).toBe('a')
    expect(history$.bookmarks[0].current.get()).toBe(0)
  })
})

describe('restoreHistory', () => {
  beforeEach(() => {
    history$.bookmarks.set([])
  })

  const clear = (keep: (x: History) => boolean) => {
    const bookmarks = history$.bookmarks.get()
    const cleared = bookmarks.filter((x) => !keep(x))
    history$.bookmarks.set(bookmarks.filter(keep))
    return cleared
  }

  it('brings the cleared entries back in order', () => {
    add('a')
    add('b')
    const cleared = clear(() => false)
    history$.restoreHistory(cleared)
    expect(history$.bookmarks.get().map((x) => x.videoId)).toEqual(['b', 'a'])
  })

  it('keeps entries recorded during the undo window', () => {
    add('a')
    const cleared = clear(() => false)
    add('c')
    history$.restoreHistory(cleared)
    expect(history$.bookmarks.get().map((x) => x.videoId)).toEqual(['c', 'a'])
  })

  it('does not overwrite progress recorded after the clear', () => {
    add('a')
    const cleared = clear(() => false)
    add('a', { current: 300 })
    history$.restoreHistory(cleared)
    const bookmarks = history$.bookmarks.get()
    expect(bookmarks.length).toBe(1)
    expect(bookmarks[0].current).toBe(300)
  })

  it('leaves the other home entries alone', () => {
    add('a')
    addMusic('a')
    const cleared = clear((x) => x.url.includes('music.'))
    history$.restoreHistory(cleared)
    expect(history$.bookmarks.get().length).toBe(2)
  })
})

describe('undo', () => {
  beforeEach(() => {
    history$.bookmarks.set([])
  })

  it('gives back the row the store holds, not the live one', () => {
    add('a')
    // What the list hands a row component: an observable, fields and all.
    const live = history$.bookmarks[0]
    const plain = snapshotEntry(live)
    expect(typeof plain?.id).toBe('string')
    expect(plain).toEqual(history$.bookmarks.get()[0])
  })

  it('a removed row comes back with its position', () => {
    add('a', { current: 120 })
    const live = history$.bookmarks[0] as unknown as History
    const removed = snapshotEntry(live)
    history$.removeHistory(live)
    expect(history$.bookmarks.get().length).toBe(0)
    history$.restoreHistory([removed!])
    expect(history$.bookmarks.get().map((x) => [x.videoId, x.current])).toEqual([['a', 120]])
  })

  it('undoing "mark finished" puts a number back', () => {
    add('a', { current: 120, duration: 600 })
    const live = history$.bookmarks[0] as unknown as History
    const wasAt = Number(live.current) || 0
    history$.markFinished(live)
    expect(history$.bookmarks[0].current.get()).toBe(600)
    history$.setProgress(live, wasAt)
    expect(history$.bookmarks.get()[0].current).toBe(120)
  })
})

describe('addHistory on YouTube Music', () => {
  beforeEach(() => {
    history$.bookmarks.set([])
  })

  it('does not record a track the radio moved past', () => {
    addMusic('m1', { current: 0 })
    addMusic('m1', { current: 0 })
    expect(history$.bookmarks.get().length).toBe(0)
  })

  it('records the track once it has played', () => {
    addMusic('m1', { current: 12 })
    expect(history$.bookmarks.get().map((x) => x.videoId)).toEqual(['m1'])
  })

  it('records a track shorter than the mark past half of it', () => {
    addMusic('short', { current: 2, duration: 6 })
    expect(history$.bookmarks.get().length).toBe(0)
    addMusic('short', { current: 3, duration: 6 })
    expect(history$.bookmarks.get().map((x) => x.videoId)).toEqual(['short'])
  })

  it('keeps the position moving on an entry that exists', () => {
    addMusic('m1', { current: 12 })
    addMusic('m1', { current: 240 })
    expect(history$.bookmarks.get().length).toBe(1)
    expect(history$.bookmarks[0].current.get()).toBe(240)
  })

  it('still records a video site entry the moment it is opened', () => {
    add('v1', { current: 0 })
    expect(history$.bookmarks.get().map((x) => x.videoId)).toEqual(['v1'])
  })
})
