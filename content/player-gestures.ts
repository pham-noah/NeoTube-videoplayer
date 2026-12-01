import { getFullscreenElement, getFullscreenVideo, isFullscreenNow } from '../lib/fullscreen'
import { SEEK_STEP_SECONDS, scrubTarget } from '../lib/seek'
import { formatTime } from '../lib/watch-progress'
import { getLevelControl, type LevelControl } from './player-levels'
import { playerOptions } from './player-options'
import { flashBadge, playerVideo, seekTo, seekStacked } from './seek'

const SWIPE_THRESHOLD_PX = 56
const PREVENT_SCROLL_THRESHOLD_PX = 4
const VERTICAL_DOMINANCE_RATIO = 1.2
const EDGE_MARGIN_PX = 24

/* A sideways drag scrubs, but only once it has clearly committed to being one:
 * starting a scrub on the way into a vertical swipe would fight the volume
 * gesture on the same finger. */
const SCRUB_START_PX = 14
const HORIZONTAL_DOMINANCE_RATIO = 1.2

/* In fullscreen the outer fifth of each side belongs to brightness (left) and
 * volume (right); the middle is still the swipe-down-to-exit gesture. A full
 * traversal of the screen height covers the whole range twice over, so a short
 * confident flick already moves a useful amount. */
const LEVEL_ZONE_RATIO = 0.2
const LEVEL_SPAN_PX = 260

/* The position a drag is aiming at, plus the clip's length when it is known, in
 * the same shape the double-tap badge uses. */
const scrubNote = (to: number, duration: number) =>
  Number.isFinite(duration) && duration > 0 ? `${formatTime(to)} / ${formatTime(duration)}` : formatTime(to)

/* A tap is only a tap while it stays put: past either of these it is a swipe, or
 * a scroll the page should have. The release has to arrive inside TAP_MAX_MS or
 * the finger was resting on the video, not tapping it. */
const TAP_MAX_MOVE_PX = 12
const TAP_MAX_MS = 260
const DOUBLE_TAP_MS = 320
const DOUBLE_TAP_DISTANCE_PX = 56

/* Press and hold plays at double speed until the finger comes up. The delay is
 * long enough that a slow tap is not read as a hold, and the movement limit is
 * the same one the page itself uses to cancel a long press. */
const HOLD_MS = 380
const HOLD_MAX_MOVE_PX = 14
const HOLD_RATE = 2

const IGNORED_TARGET_SELECTOR = [
  'button',
  'a',
  'input',
  'textarea',
  'select',
  '[contenteditable="true"]',
  '[role="slider"]',
  '[role="menuitem"]',
  '[role="listbox"]',
  '.ytPlayerProgressBarHost',
  '.ytChapteredProgressBarHost',
  '.ytp-progress-bar',
  '.ytp-progress-list',
  '.ytm-progress-bar',
  '.progress-bar-line',
  '.progress-bar-background',
  '.progress-bar',
  'ytm-engagement-panel-section-list-renderer',
  'ytm-bottom-sheet-renderer',
  'bottom-sheet-container',
  'tp-yt-paper-dialog',
  'ytm-confirm-dialog-renderer',
  '[role="dialog"]',
  '#shorts-player',
].join(', ')

const PLAYER_SELECTOR =
  '#player-container-id, #movie_player, ytm-player, .html5-video-player, #player, .ytp-player-content'

interface GestureState {
  startX: number
  startY: number
  startedAt: number
  startedFullscreen: boolean
  watchHref: string
  player: Element
  innerPlayer: Element | null
  fullscreenEl: Element | null
  cancelled: boolean
  startTime: number
  duration: number
  mode: 'idle' | 'scrub' | 'level'
  scrubTo: number | null
  level: { control: LevelControl; base: number } | null
}

function containsPoint(element: Element, x: number, y: number) {
  const rect = element.getBoundingClientRect()
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
}

/* The controls, the hint scrim and the gradient all sit beside the player
 * rather than inside it, so `closest` finds no player while the finger is
 * squarely on the video -- which is most of the screen. */
function resolvePlayer(target: Element, x: number, y: number, doc: Document): Element | null {
  const direct = target.closest(PLAYER_SELECTOR)
  if (direct) {
    return direct
  }
  for (const candidate of Array.from(doc.querySelectorAll(PLAYER_SELECTOR))) {
    if (candidate.isConnected && containsPoint(candidate, x, y)) {
      return candidate
    }
  }
  return null
}

function isGesturesBlocked(doc: Document): boolean {
  if (doc.location?.hostname === 'music.youtube.com') return true
  if (doc.location?.pathname !== '/watch') return true
  if (doc.documentElement?.classList.contains('_nou_native_mini')) return true
  if (doc.getElementById('_nou_lock_overlay') || doc.getElementById('_nou_fs_panel')) return true
  return false
}

function enterFullscreen(doc: Document, win: Window, player: Element) {
  const intentAt = Date.now()
  win.NouTubeFsIntent = intentAt
  const host = (player.closest('#player-container-id') || player.closest('#movie_player') || player) as HTMLElement
  const fsButton = host.querySelector<HTMLButtonElement>('.fullscreen-icon, .ytp-fullscreen-button')
  if (fsButton && !fsButton.disabled) {
    fsButton.click()
    const stampedAt = win.NouTubeFsIntent
    setTimeout(() => {
      if (win.NouTubeFsIntent === stampedAt && !getFullscreenElement(doc)) {
        win.NouTubeFsIntent = 0
      }
    }, 500)
    return
  }
  // The player's own button is the route YouTube expects, but it is hidden
  // while the controls are and absent on some of its shells; the video element
  // and the container are the two fallbacks that actually exist on a phone.
  const video = getFullscreenVideo(doc)
  if (video?.webkitEnterFullscreen) {
    try {
      video.webkitEnterFullscreen()
      return
    } catch {}
  }
  if (!host.requestFullscreen) {
    if (win.NouTubeFsIntent === intentAt) {
      win.NouTubeFsIntent = 0
    }
    return
  }
  Promise.resolve(host.requestFullscreen()).catch(() => {
    if (win.NouTubeFsIntent === intentAt) {
      win.NouTubeFsIntent = 0
    }
  })
}

export function exitFullscreen(doc: Document) {
  if (doc.fullscreenElement) {
    Promise.resolve(doc.exitFullscreen?.()).catch(() => {})
    return
  }
  const webkitDoc = doc as unknown as {
    webkitFullscreenElement?: Element | null
    webkitExitFullscreen?: () => unknown
  }
  if (webkitDoc.webkitFullscreenElement) {
    Promise.resolve(webkitDoc.webkitExitFullscreen?.()).catch(() => {})
    return
  }
  const video = getFullscreenVideo(doc)
  if (video?.webkitDisplayingFullscreen && video.webkitExitFullscreen) {
    try {
      video.webkitExitFullscreen()
      return
    } catch {}
  }
  // Nothing exposed a way out: the player's own toggle is the last route, and
  // it is the same control the swipe up went through to get in.
  const button = doc.querySelector<HTMLButtonElement>('.ytp-fullscreen-button, .fullscreen-icon')
  if (button && !button.disabled) {
    button.click()
  }
}

export function attachPlayerGestureListeners(doc: Document, win: Window) {
  let gesture: GestureState | null = null
  let holdTimer: number | null = null
  let held: { video: HTMLVideoElement; rate: number } | null = null
  let lastTapAt = 0
  let lastTapX = 0
  let lastTapY = 0

  const clearHoldTimer = () => {
    if (holdTimer !== null) {
      win.clearTimeout(holdTimer)
      holdTimer = null
    }
  }

  /* Release the held rate and take the pill away. Runs on every touch end and
   * on teardown, so a dropped gesture cannot leave the player stuck at 2x. */
  const endHold = () => {
    if (!held) return
    try {
      held.video.playbackRate = held.rate
    } catch {}
    held = null
    doc.getElementById('_nou_player_badge')?.remove()
  }

  const onTouchStart = (event: TouchEvent) => {
    if (event.touches.length !== 1) {
      if (gesture) gesture.cancelled = true
      return
    }
    if (isGesturesBlocked(doc)) {
      gesture = null
      return
    }

    // Every gesture here can be switched off, and the master switch has to be
    // read on the touch rather than at install: the shell pushes settings into a
    // page that often never reloads. Returning before preventDefault is what
    // hands the touch back to YouTube's own controls.
    const options = playerOptions(win)
    if (!options.gestures) {
      gesture = null
      return
    }

    // A new finger down means any click owed to the previous tap has already been
    // dispatched. Clearing the window here keeps a double tap from eating the
    // honest pause tap that follows it, which is the control a viewer reaches for
    // first when something moves unexpectedly.
    suppressedClicksUntil = 0

    const touch = event.touches[0]
    const rawTarget = event.target as { closest?: unknown; parentElement?: Element | null } | null
    const eventTarget =
      rawTarget && typeof rawTarget.closest === 'function' ? (rawTarget as Element) : (rawTarget?.parentElement ?? null)
    const target = eventTarget || doc.elementFromPoint?.(touch.clientX, touch.clientY)
    if (!target || target.closest(IGNORED_TARGET_SELECTOR)) {
      gesture = null
      return
    }

    const player = resolvePlayer(target, touch.clientX, touch.clientY, doc)
    if (!player) {
      gesture = null
      return
    }

    const host = player.closest('#player-container-id') || player.closest('#movie_player') || player
    const innerPlayer = host.querySelector('#movie_player') ?? (host.id === 'movie_player' ? host : null)
    const fsEl = getFullscreenElement(doc)
    // Fullscreen, whichever way it was entered: the document element on
    // Chrome, the video element's own presentation on iOS and some Android
    // WebViews. Only the first of those has an element to test membership on.
    if (isFullscreenNow(doc)) {
      if (fsEl && !fsEl.contains(target)) {
        gesture = null
        return
      }
      if (touch.clientY < EDGE_MARGIN_PX || touch.clientY > win.innerHeight - EDGE_MARGIN_PX) {
        gesture = null
        return
      }
    }

    // The clip's own clock, read once: every move composes from this origin so a
    // long drag cannot drift, and the duration decides how much a pixel is worth.
    const playback = playerVideo(doc)
    const inFullscreen = isFullscreenNow(doc)
    const width = win.innerWidth || 1
    const edgeControl =
      options.edgeLevels && inFullscreen && touch.clientX <= width * LEVEL_ZONE_RATIO
        ? getLevelControl('brightness', win)
        : options.edgeLevels && inFullscreen && touch.clientX >= width * (1 - LEVEL_ZONE_RATIO)
          ? getLevelControl('volume', win)
          : undefined

    const state: GestureState = {
      startX: touch.clientX,
      startY: touch.clientY,
      startedAt: Date.now(),
      startedFullscreen: inFullscreen,
      watchHref: doc.location?.href ?? '',
      player,
      innerPlayer,
      fullscreenEl: inFullscreen ? fsEl : null,
      cancelled: false,
      startTime: playback?.currentTime ?? 0,
      duration: playback?.duration ?? Number.NaN,
      mode: 'idle',
      scrubTo: null,
      level: edgeControl ? { control: edgeControl, base: edgeControl.value } : null,
    }
    gesture = state

    // Armed for every touch on the video: it only fires if the finger is still
    // down and still after HOLD_MS, and onTouchMove disarms it the moment the
    // touch turns into a swipe. Switched off, no timer is armed at all.
    clearHoldTimer()
    if (options.holdSpeed) {
      holdTimer = win.setTimeout(() => {
        holdTimer = null
        if (gesture !== state || state.cancelled || held) return
        if (!isGestureContextValid(state)) return
        const video = playerVideo(doc)
        if (!video || video.paused) return
        const rate = video.playbackRate
        if (!Number.isFinite(rate) || rate >= HOLD_RATE) return
        try {
          video.playbackRate = HOLD_RATE
        } catch {
          return
        }
        held = { video, rate }
        // The finger is still down: nothing that happens when it lifts should also
        // count as a swipe or a tap.
        state.cancelled = true
        flashBadge(doc, { shape: 'pill', title: `${HOLD_RATE}×`, ms: 0 })
      }, HOLD_MS)
    }
  }

  /* A drag keeps its badge alive for as long as the finger is down; re-flashing
   * it with a lifetime is what lets it fade, so the last value stays readable for
   * a moment after the release instead of vanishing under the thumb. */
  const fadeDragBadge = (state: GestureState) => {
    if (state.mode === 'scrub') {
      const to = state.scrubTo ?? state.startTime
      const moved = to - state.startTime
      flashBadge(doc, {
        shape: 'pill',
        title: `${moved >= 0 ? '+' : '−'}${Math.abs(Math.round(moved))} s`,
        note: scrubNote(to, state.duration),
      })
      return
    }
    if (state.level) {
      const { control } = state.level
      flashBadge(doc, { shape: 'pill', title: `${control.icon} ${control.label(control.value)}` })
    }
  }

  const isGestureContextValid = (state: GestureState) =>
    !isGesturesBlocked(doc) &&
    (doc.location?.href ?? '') === state.watchHref &&
    state.player.isConnected &&
    (state.innerPlayer === null || state.innerPlayer.isConnected) &&
    // Compared as a state, not as an element: entering fullscreen replaces the
    // element YouTube wraps the player in, and identity made the swipe down
    // look like a different page a moment after entering.
    isFullscreenNow(doc) === state.startedFullscreen

  /* Until this instant, any click that reaches the page from a tap we already
   * answered is swallowed: YouTube's own skip listens on click in some builds and
   * on touchend in others, and a second jump of the same size looks like a bug. */
  let suppressedClicksUntil = 0

  const onClick = (event: MouseEvent) => {
    if (!suppressedClicksUntil || Date.now() > suppressedClicksUntil) return
    const target = event.target as Element | null
    if (!target || typeof target.closest != 'function') return
    if (target.closest(IGNORED_TARGET_SELECTOR)) return
    if (!resolvePlayer(target, event.clientX, event.clientY, doc)) return
    suppressedClicksUntil = 0
    event.stopPropagation()
    event.preventDefault()
  }

  const onTouchMove = (event: TouchEvent) => {
    if (!gesture || gesture.cancelled) return
    if (event.touches.length !== 1 || !isGestureContextValid(gesture)) {
      gesture.cancelled = true
      clearHoldTimer()
      return
    }

    const touch = event.touches[0]
    const dx = touch.clientX - gesture.startX
    const dy = touch.clientY - gesture.startY

    if (Math.abs(dx) > HOLD_MAX_MOVE_PX || Math.abs(dy) > HOLD_MAX_MOVE_PX) {
      clearHoldTimer()
    }

    // Lock the gesture into one job the first time it is unambiguous. Once locked
    // it stays locked: a scrub that drifted up must not also turn the volume down.
    if (gesture.mode === 'idle') {
      const sideways =
        playerOptions(win).scrub &&
        Math.abs(dx) >= SCRUB_START_PX &&
        Math.abs(dx) > Math.abs(dy) * HORIZONTAL_DOMINANCE_RATIO
      const upright = Math.abs(dy) >= SCRUB_START_PX && Math.abs(dy) > Math.abs(dx) * HORIZONTAL_DOMINANCE_RATIO
      if (sideways) {
        gesture.mode = 'scrub'
        gesture.scrubTo = gesture.startTime
      } else if (upright && gesture.level) {
        gesture.mode = 'level'
      }
    }

    if (gesture.mode === 'scrub') {
      if (event.cancelable) {
        event.preventDefault()
      }
      const { to, moved } = scrubTarget(gesture.startTime, dx, win.innerWidth || 1, gesture.duration)
      gesture.scrubTo = to
      // ms: 0 keeps the badge up for the whole drag; the release re-flashes it
      // with a lifetime so it fades on its own.
      flashBadge(doc, {
        shape: 'pill',
        title: `${moved >= 0 ? '+' : '−'}${Math.abs(Math.round(moved))} s`,
        note: scrubNote(to, gesture.duration),
        ms: 0,
      })
      return
    }

    if (gesture.mode === 'level') {
      if (event.cancelable) {
        event.preventDefault()
      }
      const level = gesture.level
      if (!level) {
        return
      }
      const { control, base } = level
      // Up raises, down lowers, and the whole range is LEVEL_SPAN_PX of travel.
      const delta = (-dy / LEVEL_SPAN_PX) * (control.max - control.min)
      const value = Math.min(Math.max(Math.round(base + delta), control.min), control.max)
      control.set(value)
      flashBadge(doc, { shape: 'pill', title: `${control.icon} ${control.label(value)}`, ms: 0 })
      return
    }

    const isVerticalUp = !gesture.startedFullscreen && dy < -PREVENT_SCROLL_THRESHOLD_PX
    const isVerticalDown = gesture.startedFullscreen && dy > PREVENT_SCROLL_THRESHOLD_PX
    if (
      playerOptions(win).fullscreenSwipe &&
      (isVerticalUp || isVerticalDown) &&
      Math.abs(dy) > Math.abs(dx) * VERTICAL_DOMINANCE_RATIO
    ) {
      if (event.cancelable) {
        event.preventDefault()
      }
    }
  }

  const onTouchEnd = (event: TouchEvent) => {
    const current = gesture
    gesture = null
    clearHoldTimer()
    endHold()
    if (!current) return

    // A scrub or an edge swipe holds one badge up for the whole gesture, so its
    // release has to hand that badge back to the clock whichever way it ends.
    if (current.mode === 'scrub') {
      const target = current.scrubTo
      if (target !== null && !current.cancelled && isGestureContextValid(current)) {
        seekTo(doc, target)
        // The lift still produces a click where the thumb left the glass; letting
        // it through lands a pause or a control tap the drag never asked for. The
        // window is short and a fresh touch clears it, so a deliberate tap right
        // afterwards still counts.
        suppressedClicksUntil = Date.now() + 400
      }
      fadeDragBadge(current)
      return
    }
    if (current.mode === 'level') {
      fadeDragBadge(current)
      return
    }

    if (current.cancelled || event.changedTouches.length !== 1) return
    if (!isGestureContextValid(current)) return

    // Read once: the two branches below are the only places this release can
    // still be about a gesture someone switched off mid-touch.
    const options = playerOptions(win)
    const touch = event.changedTouches[0]
    const dx = touch.clientX - current.startX
    const dy = touch.clientY - current.startY
    const absDx = Math.abs(dx)
    const absDy = Math.abs(dy)

    // A tap, or the second half of a double tap. The page's own tap-to-pause
    // still runs either way; this only adds the jump, landing the ring where the
    // thumb did so a miss reads as a miss rather than as nothing happening.
    if (absDx <= TAP_MAX_MOVE_PX && absDy <= TAP_MAX_MOVE_PX && Date.now() - current.startedAt <= TAP_MAX_MS) {
      const now = Date.now()
      const isDouble =
        lastTapAt > 0 &&
        now - lastTapAt <= DOUBLE_TAP_MS &&
        Math.abs(touch.clientX - lastTapX) <= DOUBLE_TAP_DISTANCE_PX &&
        Math.abs(touch.clientY - lastTapY) <= DOUBLE_TAP_DISTANCE_PX
      // Keep the tap recorded either way: the third tap of a burst pairs with the
      // second one, so a run of taps keeps adding rather than stopping at two.
      lastTapAt = now
      lastTapX = touch.clientX
      lastTapY = touch.clientY
      if (isDouble && options.doubleTapSeek) {
        const step = touch.clientX < win.innerWidth / 2 ? -SEEK_STEP_SECONDS : SEEK_STEP_SECONDS
        // The page reads the same pair of taps as its own skip, and applying both
        // would move twice as far as the badge just promised. Take the tap here:
        // the touch end is stopped, and the click it would still produce is
        // swallowed for a moment afterwards.
        if (event.cancelable) {
          event.preventDefault()
        }
        event.stopPropagation()
        suppressedClicksUntil = Date.now() + 400
        seekStacked(doc, step, { x: touch.clientX, y: touch.clientY })
      }
      return
    }

    if (absDy <= absDx * VERTICAL_DOMINANCE_RATIO) return

    if (!options.fullscreenSwipe) return

    if (!current.startedFullscreen && dy <= -SWIPE_THRESHOLD_PX) {
      enterFullscreen(doc, win, current.player)
    } else if (current.startedFullscreen && dy >= SWIPE_THRESHOLD_PX) {
      exitFullscreen(doc)
    }
  }

  const onTouchCancel = () => {
    gesture = null
    clearHoldTimer()
    endHold()
  }

  doc.addEventListener('touchstart', onTouchStart, { capture: true, passive: true })
  doc.addEventListener('touchmove', onTouchMove, { capture: true, passive: false })
  // The end of a seek tap has to be stoppable, or the page's own double-tap skip
  // lands on top of ours.
  doc.addEventListener('touchend', onTouchEnd, { capture: true, passive: false })
  doc.addEventListener('touchcancel', onTouchCancel, { capture: true, passive: true })
  doc.addEventListener('click', onClick, { capture: true, passive: false })

  return () => {
    gesture = null
    clearHoldTimer()
    endHold()
    suppressedClicksUntil = 0
    doc.removeEventListener('touchstart', onTouchStart, { capture: true })
    doc.removeEventListener('touchmove', onTouchMove, { capture: true })
    doc.removeEventListener('touchend', onTouchEnd, { capture: true })
    doc.removeEventListener('touchcancel', onTouchCancel, { capture: true })
    doc.removeEventListener('click', onClick, { capture: true })
  }
}

export function isPlayerGesturesSupported(win: Window, doc: Document): boolean {
  if (win.NouTubeIOS) {
    return Boolean(doc.fullscreenEnabled)
  }
  return Boolean(win.isAndroid)
}

export function installPlayerGestures() {
  if (!isPlayerGesturesSupported(window, document)) {
    return
  }

  const root = window as Window & typeof globalThis & { __noutubePlayerGesturesInit?: boolean }
  if (root.__noutubePlayerGesturesInit) {
    return
  }
  root.__noutubePlayerGesturesInit = true

  attachPlayerGestureListeners(document, window)
}
