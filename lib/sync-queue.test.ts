import { describe, expect, it } from 'bun:test'
import type { Bookmark } from '@/states/bookmarks'
import { getQueueDocument, getQueueSignature, mergeQueueDocument, type QueueDocument } from './sync-queue'

const at = (ms: number) => new Date(ms)

const row = (url: string, updatedAt: number, title = url): Bookmark => ({
  id: url,
  url,
  title,
  created_at: at(updatedAt),
  updated_at: at(updatedAt),
  json: {},
})

const doc = (bookmarks: Bookmark[], lastPlayedUrl = '', lastPlayedEnded = false): QueueDocument => ({
  bookmarks,
  lastPlayedUrl,
  lastPlayedEnded,
})

describe('getQueueDocument', () => {
  it('copies the list and keeps the pointer', () => {
    const bookmarks = [row('a', 1), row('b', 2)]
    const document = getQueueDocument({ bookmarks, lastPlayedUrl: 'a', lastPlayedEnded: true })

    expect(document.lastPlayedUrl).toBe('a')
    expect(document.lastPlayedEnded).toBe(true)
    expect(document.bookmarks).not.toBe(bookmarks)
    expect(document.bookmarks[0]).not.toBe(bookmarks[0])
  })

  it('gives plain JSON, since that is what the server stores', () => {
    const document = getQueueDocument({ bookmarks: [row('a', 1)], lastPlayedUrl: '', lastPlayedEnded: false })

    expect(JSON.parse(JSON.stringify(document))).toEqual(document)
    expect(typeof document.bookmarks[0].updated_at).toBe('string')
  })
})

describe('getQueueSignature', () => {
  it('is the same for the same queue', () => {
    const list = [row('a', 1), row('b', 2)]
    expect(getQueueSignature(doc(list))).toBe(getQueueSignature(doc(list.map((item) => ({ ...item })))))
  })

  it('moves when the order does', () => {
    expect(getQueueSignature(doc([row('a', 1), row('b', 2)]))).not.toBe(
      getQueueSignature(doc([row('b', 2), row('a', 1)])),
    )
  })

  it('moves when the pointer does', () => {
    expect(getQueueSignature(doc([row('a', 1)], 'a'))).not.toBe(getQueueSignature(doc([row('a', 1)], '')))
  })
})

describe('mergeQueueDocument', () => {
  it('takes the newer copy of an item both devices have', () => {
    const base = doc([row('a', 100, 'old title')])
    const local = doc([row('a', 100, 'old title')])
    const remote = doc([row('a', 200, 'new title')])

    expect(mergeQueueDocument(base, local, remote).bookmarks[0].title).toBe('new title')
  })

  it('keeps what only one side added, in the order it was added', () => {
    const merged = mergeQueueDocument(doc([]), doc([row('local', 1)]), doc([row('remote', 2)]))

    expect(merged.bookmarks.map((bookmark) => bookmark.url)).toEqual(['local', 'remote'])
  })

  it('treats an item dropped on one device as dropped, not as missing', () => {
    const base = doc([row('a', 100), row('b', 100)])
    // Removed here; the other device still has the copy both agreed on.
    const local = doc([row('a', 100)])
    const remote = doc([row('a', 100), row('b', 100)])

    expect(mergeQueueDocument(base, local, remote).bookmarks.map((bookmark) => bookmark.url)).toEqual(['a'])
  })

  it('keeps an item the other device removed', () => {
    const base = doc([row('a', 100), row('b', 100)])
    const local = doc([row('a', 100), row('b', 100)])
    const remote = doc([row('a', 100)])

    expect(mergeQueueDocument(base, local, remote).bookmarks.map((bookmark) => bookmark.url)).toEqual(['a'])
  })

  it('keeps an item that changed here even though it is gone there', () => {
    const base = doc([row('a', 100, 'old')])
    const local = doc([row('a', 150, 'renamed here')])
    const remote = doc([])

    expect(mergeQueueDocument(base, local, remote).bookmarks.map((bookmark) => bookmark.title)).toEqual([
      'renamed here',
    ])
  })

  it('lets the device that is listening own the pointer', () => {
    const merged = mergeQueueDocument(doc([]), doc([row('a', 1)], 'a', false), doc([row('b', 2)], 'b', true))

    expect(merged.lastPlayedUrl).toBe('a')
    expect(merged.lastPlayedEnded).toBe(false)
  })

  it('falls back to the other device’s pointer when this one has none', () => {
    const merged = mergeQueueDocument(doc([]), doc([row('a', 1)]), doc([row('b', 2)], 'b', true))

    expect(merged.lastPlayedUrl).toBe('b')
    expect(merged.lastPlayedEnded).toBe(true)
  })

  it('does not list the same url twice', () => {
    const merged = mergeQueueDocument(doc([]), doc([row('a', 1)]), doc([row('a', 2)]))

    expect(merged.bookmarks).toHaveLength(1)
  })
})
