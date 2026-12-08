import type { Bookmark } from '@/states/bookmarks'
import { same } from '@/lib/supabase/sync/merge'

/**
 * The queue as one document, because that is what it is: an ordered list, where
 * the order carries the meaning and no row stands alone.
 *
 * Merging two queues is not a union: an item dropped on one device and still
 * listed on the other is gone, not back. The last state both agreed on tells a
 * removal from an item the other device never had, so that state is carried
 * along with the list.
 */
export interface QueueDocument {
  bookmarks: Bookmark[]
  lastPlayedUrl: string
  lastPlayedEnded: boolean
}

const stamp = (row: Bookmark) => {
  const updated = row.updated_at instanceof Date ? row.updated_at.getTime() : Date.parse(String(row.updated_at))
  const created = row.created_at instanceof Date ? row.created_at.getTime() : Date.parse(String(row.created_at))
  return (Number.isNaN(updated) ? 0 : updated) || (Number.isNaN(created) ? 0 : created)
}

export function getQueueDocument(source: {
  bookmarks: Bookmark[]
  lastPlayedUrl: string
  lastPlayedEnded: boolean
}): QueueDocument {
  const bookmarks = source.bookmarks.map((row) => JSON.parse(JSON.stringify(row)) as Bookmark)
  return { bookmarks, lastPlayedUrl: source.lastPlayedUrl, lastPlayedEnded: source.lastPlayedEnded }
}

/** What a sync would carry, as a string to compare without building the document twice. */
export function getQueueSignature(source: {
  bookmarks: Bookmark[]
  lastPlayedUrl: string
  lastPlayedEnded: boolean
}): string {
  return `${source.bookmarks.map((row) => `${row.url}@${stamp(row)}`).join('|')}#${source.lastPlayedUrl}#${source.lastPlayedEnded}`
}

export function mergeQueueDocument(
  base: QueueDocument | undefined,
  local: QueueDocument,
  remote: QueueDocument,
): QueueDocument {
  const baseByUrl = new Map((base?.bookmarks ?? []).map((row) => [row.url, row]))
  const localByUrl = new Map(local.bookmarks.map((row) => [row.url, row]))
  const remoteByUrl = new Map(remote.bookmarks.map((row) => [row.url, row]))

  // Only a url both sides knew about, and that is now gone from one of them
  // while the other still holds exactly the copy they shared, is a removal.
  const dropped = new Set<string>()
  for (const [url, row] of baseByUrl) {
    const here = localByUrl.get(url)
    const there = remoteByUrl.get(url)
    if (!here && there && same(there, row)) dropped.add(url)
    if (here && !there && same(here, row)) dropped.add(url)
  }

  const pick = (url: string) => {
    const here = localByUrl.get(url)
    const there = remoteByUrl.get(url)
    if (!here) return there
    if (!there) return here
    return stamp(there) > stamp(here) ? there : here
  }

  const order = [...local.bookmarks.map((row) => row.url), ...remote.bookmarks.map((row) => row.url)]
  const seen = new Set<string>()
  const bookmarks: Bookmark[] = []
  for (const url of order) {
    if (seen.has(url) || dropped.has(url)) continue
    seen.add(url)
    const row = pick(url)
    if (row) bookmarks.push(row)
  }

  // Whoever is listening now owns the pointer: a queue resumed here is the one
  // that should carry on, and the other device learns it on the next pull.
  return {
    bookmarks,
    lastPlayedUrl: local.lastPlayedUrl || remote.lastPlayedUrl,
    lastPlayedEnded: local.lastPlayedUrl ? local.lastPlayedEnded : remote.lastPlayedEnded,
  }
}
