import { getBookmarkKey } from './url'
import { MIN_RESUME_SECONDS, isUnfinished, type WatchProgress } from './watch-progress'

/*
 * A saved library is mostly videos that were never opened: you star ten in a
 * sitting and watch two. The list had no way to say which was which -- every
 * row looked alike, so the ones you had already seen were as tempting as the
 * ones you had not.
 *
 * The state comes from NeoTube's own history, matched by the same page identity
 * the star uses (getBookmarkKey), so a video watched from a playlist still
 * counts as watched when you open it from the library.
 */
export type WatchState = 'unwatched' | 'watching' | 'watched'
export type WatchFilter = 'all' | 'unwatched' | 'watching'

export function buildProgressIndex(entries: (WatchProgress & { url: string })[]) {
  const index = new Map<string, WatchProgress>()
  for (const entry of entries) {
    const key = getBookmarkKey(entry.url)
    if (!key) {
      continue
    }
    const existing = index.get(key)
    // History is newest-first, and the first entry for a video is the latest
    // visit; a second, older one must not overwrite it.
    if (!existing || (entry.current ?? 0) > (existing.current ?? 0)) {
      index.set(key, { current: entry.current, duration: entry.duration })
    }
  }
  return index
}

export function watchStateOf(url: string, index: Map<string, WatchProgress>): WatchState {
  const progress = index.get(getBookmarkKey(url))
  if (!progress) {
    return 'unwatched'
  }
  if (isUnfinished(progress)) {
    return 'watching'
  }
  // A video opened and closed in the first seconds is not "watched" -- the same
  // floor the resume rule uses, so a two-second blip stays on offer rather than
  // being filed away as seen.
  return progress.current >= MIN_RESUME_SECONDS ? 'watched' : 'unwatched'
}

export function countWatchStates(urls: string[], index: Map<string, WatchProgress>) {
  const counts: Record<WatchState, number> = { unwatched: 0, watching: 0, watched: 0 }
  for (const url of urls) {
    counts[watchStateOf(url, index)] += 1
  }
  return counts
}

export function matchesWatchFilter(url: string, filter: WatchFilter, index: Map<string, WatchProgress>) {
  if (filter === 'all') {
    return true
  }
  return watchStateOf(url, index) === filter
}
