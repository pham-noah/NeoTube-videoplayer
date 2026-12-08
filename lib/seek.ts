/*
 * Two things a viewer asks the watch page for constantly and it never answers:
 * "put me back ten seconds" and "jump to the part this description names".
 * The arithmetic behind both is small enough to be wrong in four ways, so it
 * lives here, away from the DOM, where it can be tested.
 */
import { formatTime } from './watch-progress'

export const SEEK_STEP_SECONDS = 10

export interface SeekResult {
  from: number
  to: number
  moved: number
}

/* A seek never leaves the clip. An unknown duration (a live stream, a player
 * that has not reported one yet) must not become NaN, and the step is trimmed to
 * whatever room is left, so the badge can tell the truth about how far it went. */
export function clampSeek(current: number, delta: number, duration: number): SeekResult {
  const total = Number.isFinite(duration) && duration > 0 ? duration : Number.POSITIVE_INFINITY
  const start = Math.min(Math.max(Number(current) || 0, 0), total)
  const target = Math.min(Math.max(start + delta, 0), total)
  return { from: start, to: target, moved: target - start }
}

/*
 * Dragging across the picture scrubs, and the full width of the screen is worth
 * a bounded stretch of the clip rather than the whole thing: a 90-minute talk
 * would otherwise move 13 s per pixel. Half the clip capped at two minutes
 * keeps a feature film responsive and a 10-minute video precise.
 */
export const SCRUB_MAX_SECONDS = 120

export function scrubTarget(from: number, dx: number, width: number, duration: number): SeekResult {
  const known = Number.isFinite(duration) && duration > 0
  const span = known ? Math.min(duration * 0.5, SCRUB_MAX_SECONDS) : SCRUB_MAX_SECONDS
  // A drag longer than the screen still counts, but one finger cannot travel
  // past the edge, so the fraction is capped instead of extrapolated.
  const travelled = width > 0 ? Math.min(Math.max(dx / width, -1), 1) : 0
  return clampSeek(from, travelled * span, duration)
}

export interface Chapter {
  seconds: number
  /** The stamp as the author wrote it: 1:04, or 1:02:10 for long ones. */
  clock: string
  /** Whatever followed the stamp on its line, cleaned up; may be empty. */
  label: string
}

const stampPattern = /(?:\d{1,2}:)?\d{1,2}:\d{2}/g
const labelLead = /^[\s\-–—:|.)\]]+/
const LABEL_MAX = 40

export function parseClock(clock: string): number {
  const parts = clock.split(':').map((part) => Number(part))
  if (parts.some((part) => !Number.isFinite(part))) {
    return 0
  }
  return parts.reduce((total, part) => total * 60 + part, 0)
}

/*
 * Descriptions are chapter lists with prose in the way: "0:00 Intro" on one
 * line, "1:04 - The meadow" on the next, sometimes several stamps on a line.
 * Reading them out of the raw text keeps the card honest about what the author
 * wrote, and the label is the words that follow the stamp rather than our guess
 * at a title.
 */
export function parseChapters(text: string, limit = 8): Chapter[] {
  const chapters: Chapter[] = []
  const seen = new Set<number>()
  for (const line of String(text || '').split(/\r?\n/)) {
    const stamps = Array.from(line.matchAll(stampPattern))
    for (let index = 0; index < stamps.length; index++) {
      const match = stamps[index]
      const start = match.index ?? 0
      if (start > 0 && /[\d:]/.test(line[start - 1])) {
        continue
      }
      const seconds = parseClock(match[0])
      if (seconds < 0 || seen.has(seconds)) {
        continue
      }
      const next = stamps[index + 1]?.index ?? -1
      const tail = line.slice(start + match[0].length, next >= 0 ? next : undefined)
      const label = tail.replace(labelLead, '').replace(/\s+/g, ' ').trim().slice(0, LABEL_MAX)
      seen.add(seconds)
      chapters.push({ seconds, clock: formatTime(seconds), label })
      if (chapters.length >= limit) {
        return chapters
      }
    }
  }
  return chapters
}

/*
 * Which chapter a position falls inside. The stamps are honoured in the order
 * they were written, which is not always the order they play in -- authors do
 * put a recap after the intro -- so the answer is the nearest stamp at or
 * before the position, not the first one found.
 */
export function chapterAt(seconds: number, chapters: Chapter[]): Chapter | undefined {
  let found: Chapter | undefined
  for (const chapter of chapters) {
    if (chapter.seconds <= seconds && (!found || chapter.seconds > found.seconds)) {
      found = chapter
    }
  }
  return found
}
