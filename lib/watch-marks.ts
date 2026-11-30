import type { WatchProgress } from './watch-progress'
import { getVideoIdFromUrl } from './video-id'
import { MIN_RESUME_SECONDS, isUnfinished, progressPercent } from './watch-progress'

/*
 * YouTube's feed, annotated with what NeoTube knows and YouTube keeps to itself:
 * which of these you already finished, and how far into the others you got.
 *
 * Shipped into the page as a plain object -- video id to seconds -- because the
 * content script cannot ask the app anything once the document is running.
 */
export interface WatchMark {
  current: number
  duration: number
}

export const MAX_WATCH_MARKS = 500

export function toWatchMarks(entries: (WatchProgress & { url: string })[]): Record<string, WatchMark> {
  const marks: Record<string, WatchMark> = {}
  // A counter rather than Object.keys().length in the loop: the whole history is
  // walked on every playback tick, and recounting the map on each accepted entry
  // made that quadratic for no reason.
  let count = 0
  for (const entry of entries) {
    if (!entry.duration || entry.duration <= 0) {
      continue
    }
    const id = getVideoIdFromUrl(entry.url)
    if (!id || marks[id]) {
      // History is newest-first: the first mention is the latest visit.
      continue
    }
    marks[id] = { current: entry.current, duration: entry.duration }
    count += 1
    if (count >= MAX_WATCH_MARKS) {
      break
    }
  }
  return marks
}

export type FeedMark = { kind: 'done' } | { kind: 'progress'; percent: number }

export function feedMarkFor(mark: WatchMark | undefined): FeedMark | null {
  if (!mark) {
    return null
  }
  if (isUnfinished(mark)) {
    return { kind: 'progress', percent: progressPercent(mark) }
  }
  // The same five-second floor as the resume rule: a two-second blip is not a
  // video you have seen.
  return mark.current >= MIN_RESUME_SECONDS ? { kind: 'done' } : null
}
