/*
 * Seeking, and saying so. A double tap on this player used to do nothing at all
 * -- the gesture handler only knew two swipes -- and after it starts working the
 * tap has to answer, because a jump with no feedback reads as a missed tap. The
 * badge is drawn where the thumb landed, inside whatever root is on screen, and
 * fades after about half a second.
 */
import { clampSeek } from '../lib/seek'
import { formatTime } from '../lib/watch-progress'
import { overlayHost } from './overlay'

const badgeId = '_nou_player_badge'
const badgeMs = 620

export interface BadgeOptions {
  title: string
  note?: string
  /** Shape: a ring for a seek, a pill for a rate. */
  shape?: 'ring' | 'pill'
  /** Viewport point the ring is centred on. */
  x?: number
  y?: number
  ms?: number
}

export function playerVideo(doc: Document = document): HTMLVideoElement | null {
  const video = doc.querySelector('#movie_player video') || doc.querySelector('video')
  // `currentTime in video` is the only capability that matters, and unlike an
  // instanceof check against the page's HTMLElement it still answers when this
  // module is exercised outside a browser.
  return video && 'currentTime' in video ? (video as HTMLVideoElement) : null
}

let badgeTimer: number | null = null

/* One node per gesture, not one per move: a scrub reports every frame, and
 * tearing the badge down and rebuilding it at that rate is visible as a stutter
 * on the very thing the viewer is dragging. The badge is updated in place and
 * only its lifetime is rescheduled. */
export function flashBadge(doc: Document, options: BadgeOptions): HTMLElement | null {
  const view = doc.defaultView
  if (badgeTimer !== null) {
    view?.clearTimeout(badgeTimer)
    badgeTimer = null
  }

  // A badge that outlives the entrance animation needs the class that cancels it:
  // ms: 0 means a drag is keeping it up, and the animation's last frame is opacity 0.
  const live = options.ms === 0
  const base = options.shape === 'pill' ? '_nou_badge _nou_badge_pill' : '_nou_badge'
  const className = live ? `${base} _nou_badge_live` : base
  let badge = doc.getElementById(badgeId) as HTMLElement | null
  if (!badge) {
    if (!doc.body) {
      return null
    }
    badge = doc.createElement('div')
    badge.id = badgeId
    badge.className = className
    overlayHost(doc).append(badge)
  } else if (badge.className !== className) {
    badge.className = className
  }

  if (options.x != null && options.y != null) {
    badge.style.left = `${Math.round(options.x)}px`
    badge.style.top = `${Math.round(options.y)}px`
  }

  const title = (badge.firstElementChild as HTMLElement | null) ?? badge.appendChild(doc.createElement('b'))
  title.textContent = options.title
  if (options.note) {
    const note = (title.nextElementSibling as HTMLElement | null) ?? badge.appendChild(doc.createElement('span'))
    note.textContent = options.note
  } else {
    title.nextElementSibling?.remove()
  }

  // Re-append if a navigation replaced the root the badge was living in.
  if (!badge.isConnected) {
    overlayHost(doc).append(badge)
  }

  // ms: 0 means "stay until whoever drew it takes it away" -- a drag keeps its
  // badge up for as long as the finger is down.
  if (options.ms === 0) {
    return badge
  }
  const lifetime = options.ms ?? badgeMs
  badgeTimer = view ? view.setTimeout(() => badge?.remove(), lifetime) : null
  return badge
}

/* Returns the time it landed on, or null when there is nothing to seek. */
export function seekBy(doc: Document, delta: number, point?: { x: number; y: number }): number | null {
  const video = playerVideo(doc)
  if (!video) {
    return null
  }
  const { to } = clampSeek(video.currentTime, delta, video.duration)
  if (!Number.isFinite(to)) {
    return null
  }
  try {
    video.currentTime = to
  } catch {
    return null
  }
  const duration = Number.isFinite(video.duration) ? ` / ${formatTime(video.duration)}` : ''
  flashBadge(doc, {
    title: `${delta >= 0 ? '+' : '−'}${Math.abs(Math.round(delta))} s`,
    note: `${formatTime(to)}${duration}`,
    x: point?.x,
    y: point?.y,
  })
  return to
}

export function seekTo(doc: Document, seconds: number): boolean {
  const video = playerVideo(doc)
  if (!video) {
    return false
  }
  try {
    video.currentTime = Math.max(0, seconds)
    // Any jump that was not a double tap ends the run: a scrub, a chapter chip or
    // the page's own seeker leaves the playhead somewhere the streak never
    // visited, and measuring the next tap from that old base would jump to a
    // position the viewer never asked for.
    resetSeekChain()
    return true
  } catch {
    return false
  }
}

/*
 * A second double tap inside the same second is the viewer asking for another
 * jump, and counting from the position the streak started keeps the answer
 * honest: three taps is +30 s from where they began, not +10 s applied to a
 * target that has already moved, and not +60 s when the page's own seeker also
 * fires on the same taps.
 */
const chainMs = 900
const maxChain = 6

let chain: { base: number; step: number; count: number; at: number } | null = null

export function resetSeekChain() {
  chain = null
}

export function seekStacked(doc: Document, step: number, point?: { x: number; y: number }): number | null {
  const video = playerVideo(doc)
  if (!video) {
    return null
  }
  const now = Date.now()
  const previous = chain !== null && chain.step === step && now - chain.at <= chainMs ? chain : null
  const base = previous ? previous.base : video.currentTime
  const count = previous ? Math.min(previous.count + 1, maxChain) : 1
  const { to, moved } = clampSeek(base, step * count, video.duration)
  if (!Number.isFinite(to)) {
    return null
  }
  try {
    video.currentTime = to
  } catch {
    return null
  }
  chain = { base, step, count, at: now }
  const duration = Number.isFinite(video.duration) ? ` / ${formatTime(video.duration)}` : ''
  flashBadge(doc, {
    title: `${moved >= 0 ? '+' : '−'}${Math.abs(Math.round(moved))} s`,
    note: `${formatTime(to)}${duration}`,
    x: point?.x,
    y: point?.y,
  })
  return to
}
