import { withResumeTime, withoutResumeTime } from './resume-url'

/*
 * What "half watched" means, in one place.
 *
 * Two surfaces ask the same question -- the Watching tab in history and the
 * shelf that fills a dead home feed -- and the history row has to answer it a
 * third time to build its resume link. They must not drift: a video counted as
 * unfinished by the shelf has to be the one that opens three minutes in.
 */

// Resuming at the exact stop would start under the pause overlay; a video
// watched to the end should start over rather than replay its credits. A video
// opened for a few seconds was a mistaken tap, not a watch.
export const END_MARGIN_SECONDS = 15
export const MIN_RESUME_SECONDS = 5
const REWIND_SECONDS = 5

export interface WatchProgress {
  current: number
  duration: number
}

export function remainingSeconds({ current, duration }: WatchProgress) {
  const total = Number(duration) || 0
  const seen = Number(current) || 0
  return Math.max(0, total - seen)
}

/* Minutes and seconds as a person reads them: 12:04, 1:02:10. Shared so the
 * history row's badge, the resume card's position line and every future
 * "how long is this" label cannot disagree about the same number. */
export function formatTime(seconds: number) {
  const total = Math.max(0, Math.round(Number(seconds) || 0))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const secs = total % 60
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
    : `${minutes}:${String(secs).padStart(2, '0')}`
}

export function isUnfinished(progress: WatchProgress) {
  const total = Number(progress.duration) || 0
  const seen = Number(progress.current) || 0
  return total > 0 && seen >= MIN_RESUME_SECONDS && total - seen > END_MARGIN_SECONDS
}

export function progressPercent({ current, duration }: WatchProgress) {
  const total = Number(duration) || 0
  if (total <= 0) {
    return 0
  }
  // Number(current) can be NaN when a stored entry is missing its position; a
  // NaN width is not a width at all, so the bar vanished instead of sitting at 0.
  const seen = Number(current) || 0
  return Math.min(100, Math.max(0, (seen / total) * 100))
}

/* The url to open: the saved position less a small rewind, or the plain url
 * once there is nothing left worth resuming. The decision is isUnfinished's,
 * so the link and the list can never disagree about whether a video counts. */
export function resumeUrl(url: string, progress: WatchProgress) {
  if (!isUnfinished(progress)) {
    return withoutResumeTime(url)
  }
  const seen = Number(progress.current) || 0
  return withResumeTime(url, Math.max(seen - REWIND_SECONDS, 0))
}

/* Newest first, capped: both callers show a short list, and history is already
 * ordered that way, so this only filters and clips. The same video can be in
 * history twice (a rewatch), and both would land on one shelf. */
export function unfinished<T extends WatchProgress & { url?: string }>(entries: T[], limit = 10) {
  const seen = new Set<string>()
  const picked: T[] = []
  for (const entry of entries) {
    if (!isUnfinished(entry)) {
      continue
    }
    if (entry.url) {
      if (seen.has(entry.url)) {
        continue
      }
      seen.add(entry.url)
    }
    picked.push(entry)
    if (picked.length >= limit) {
      break
    }
  }
  return picked
}
