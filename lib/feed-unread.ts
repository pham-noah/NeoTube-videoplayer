import type { Bookmark } from '@/states/bookmarks'

import { feedTimestamp } from '@/lib/feed-time'

/*
 * How many feed videos arrived since the sheet was last opened.
 *
 * Feeds refresh in the background with nothing on screen to say so: the RSS
 * button looked identical whether it held one unwatched upload or thirty. The
 * count is the difference between the newest publish dates and the moment the
 * list was last read.
 *
 * A feed that has never been opened reports zero rather than everything: on a
 * first subscription the cache is filled with months of old uploads, and a
 * badge reading "40" for videos from last year teaches people to ignore it.
 */

const MAX_BADGE = 99

export function unreadFeedCount(bookmarks: Pick<Bookmark, 'created_at'>[], seenAt: number | null) {
  if (!seenAt) {
    return 0
  }
  let count = 0
  for (const bookmark of bookmarks) {
    if (feedTimestamp(bookmark.created_at) > seenAt) {
      count++
    }
  }
  return Math.min(count, MAX_BADGE)
}

/** The badge text, or null when there is nothing to say. */
export function unreadFeedBadge(count: number) {
  if (count <= 0) {
    return null
  }
  return count > MAX_BADGE ? `${MAX_BADGE}+` : `${count}`
}
