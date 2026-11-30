import { withResumeTime, withoutResumeTime } from './resume-url'
import { filterHomeHistory } from './history-filter'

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

// The last stretch of a long video is credits, a sponsor read and an outro --
// not something to offer back. A two-hour documentary stopped at 90% has twelve
// minutes of nothing left, so it counts as watched instead of sitting in
// Continue watching forever. Short videos keep the 15 s margin, which is the
// stricter of the two rules for anything under two and a half minutes.
export const AUTO_FINISH_PERCENT = 90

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
  return (
    total > 0 &&
    seen >= MIN_RESUME_SECONDS &&
    total - seen > END_MARGIN_SECONDS &&
    progressPercent(progress) < AUTO_FINISH_PERCENT
  )
}

/* Past this floor a video counts as watched at all: below it the page was
 * opened and left, which is neither a watch nor something to resume. Shared so
 * the history row's label and the library's watched/unwatched chip cannot
 * disagree about the same entry. */
export function hasStarted({ current }: WatchProgress) {
  return (Number(current) || 0) >= MIN_RESUME_SECONDS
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

/*
 * The shelf on a dead home feed and the history sheet ask the same question --
 * which entries belong to this home -- so this is filterHomeHistory's answer,
 * not a second rule. The shelf used to test the url for 'youtube.com', which
 * music.youtube.com satisfies, so the video site's shelf offered music tracks.
 */
export function unfinishedForHome<T extends WatchProgress & { url?: string; title?: string | null }>(
  entries: T[],
  home: string,
  limit = 10,
) {
  return unfinished(filterHomeHistory(entries, home), limit)
}
