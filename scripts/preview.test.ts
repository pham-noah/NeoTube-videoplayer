/**
 * The preview fixtures, checked against the interfaces they are meant to look like.
 *
 * A wrong shape does not fail at the seed: it writes cleanly and then kills a screen
 * that has nothing to do with it (history rows under `bookmarks` make the header
 * throw). So the assertions here are the fields the stores actually read.
 */

import { beforeAll, describe, expect, test } from 'bun:test'

type Row = Record<string, any>
type Snapshot = { id: string; bookmarks?: Row[]; folders?: Row[]; feeds?: Row[] }
type Preview = {
  fixtures: (opts?: { history?: number; library?: number; folders?: number; feeds?: number }) => Snapshot[]
  seedScript: (records: Snapshot[]) => string
}

let preview: Preview

beforeAll(async () => {
  // A string specifier: the script is plain ESM with no declaration file, and a
  // static import would put its types in the app program's way.
  preview = await import('./preview.mjs' as string)
})

describe('preview fixtures', () => {
  test('write one record per store, keyed by the itemID each store syncs under', () => {
    const records = preview.fixtures({ history: 3, library: 2, folders: 1, feeds: 4 })
    expect(records.map((r) => r.id)).toEqual(['history', 'bookmarks', 'folders', 'feeds'])
  })

  test('history rows carry the fields History does, with a numeric updatedAt', () => {
    const [history] = preview.fixtures({ history: 300, library: 0, folders: 0 })
    const rows = history.bookmarks ?? []
    expect(rows).toHaveLength(300)
    for (const row of rows) {
      expect(Object.keys(row).sort()).toEqual(
        ['current', 'duration', 'id', 'thumbnail', 'title', 'updatedAt', 'url', 'videoId'].sort(),
      )
      expect(typeof row.updatedAt).toBe('number')
      expect(row.url).toBe(`https://m.youtube.com/watch?v=${row.videoId}`)
      expect(row.current).toBeLessThanOrEqual(row.duration)
    }
    expect(new Set(rows.map((r: Row) => r.videoId)).size).toBe(300)
  })

  test('the list covers unwatched, in progress and finished, so a filter has something to split', () => {
    const [history] = preview.fixtures({ history: 300, library: 0, folders: 0 })
    const rows = history.bookmarks ?? []
    expect(rows.some((r: Row) => r.current === 0)).toBe(true)
    expect(rows.some((r: Row) => r.current > 0 && r.current < r.duration)).toBe(true)
    expect(rows.some((r: Row) => r.current === r.duration)).toBe(true)
  })

  test('library rows are Bookmark rows, never History rows', () => {
    const [library] = preview.fixtures({ history: 0, library: 120, folders: 0 })
    expect(library.id).toBe('bookmarks')
    for (const row of library.bookmarks ?? []) {
      expect(Object.keys(row).sort()).toEqual(
        ['createdAtMs', 'id', 'json', 'thumbnail', 'title', 'updatedAtMs', 'url'].sort(),
      )
      expect(row.json.id).toBe(row.id)
      // getBookmarkUrls reads this; a History row here leaves it undefined and the
      // header throws on allStarred.has(...).
      expect(row.json.deleted).toBeUndefined()
    }
  })

  test('the seeding script targets the app database, table and keyPath', () => {
    const script = preview.seedScript(preview.fixtures({ history: 2 }))
    expect(script).toContain("indexedDB.open('noutube')")
    expect(script).toContain("db.transaction('store', 'readwrite')")
    expect(script).toContain('put(record)')
    // Dates survive IndexedDB's structured clone but not JSON, so they are built in
    // the page rather than stringified into it.
    expect(script).toContain('new Date(b.createdAtMs)')
  })
})
