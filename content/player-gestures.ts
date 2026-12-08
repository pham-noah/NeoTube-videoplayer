import { getFullscreenElement, getFullscreenVideo, isFullscreenNow } from '../lib/fullscreen'
import { SEEK_STEP_SECONDS, chapterAt, parseChapters, scrubTarget, type Chapter } from '../lib/seek'
import { formatTime } from '../lib/watch-progress'
import { beginFullscreenTransition } from './fullscreen-transition'
import { getLevelControl, type LevelControl } from './player-levels'
import { playerOptions } from './player-options'
import { flashBadge, playerVideo, seekTo, seekStacked } from './seek'
import { readVideoInfo } from './video-info'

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
 * the same shape the double-tap badge uses. A drag that lands inside a chapter
 * says which one: on a portrait watch page that is the only place chapters are
 * ever named while the video plays, because the list itself lives behind the
 * description. */
const scrubNote = (to: number, duration: number, chapters: Chapter[] = []) => {
  const clock =
    Number.isFinite(duration) && duration > 0 ? `${formatTime(to)} / ${formatTime(duration)}` : formatTime(to)
  const chapter = chapterAt(to, chapters)
  return chapter?.label ? `${chapter.label} · ${clock}` : clock
}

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

/* Only the middle half of the picture arms the hold. The outer quarter of each
 * side is where a brightness or volume drag starts in fullscreen, and a finger
 * that settles there for 380 ms before it moves was turning into 2x and
 * cancelling a slider drag that had only just begun. 0.25 per side leaves the
 * level zones, which begin a fifth in, with a margin before the hold can arm. */
const HOLD_ZONE_RATIO = 0.25

/* An edge level engages at exactly the distance that ends a tap, so the two
 * decisions cannot overlap: a tap that drifts is still a tap, and one more pixel
 * on an edge is a drag. The threshold is then subtracted from the travel rather
 * than ignored, because measuring from the touch start snaps the level by those
 * pixels the moment it engages. */
const LEVEL_START_PX = TAP_MAX_MOVE_PX

/* The platform's long-press UI -- Chrome's own sheet, the WebView's context menu,
 * a text selection -- has no business over a video held for speed. It is refused
 * inside this area and left alone everywhere else on the page. */
const PLAYER_AREA_SELECTOR = '#movie_player, #player-container-id, .html5-video-player'
const LONG_PRESS_EVENTS = ['contextmenu', 'selectstart', 'dragstart'] as const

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
  /* The video the touch started on. A locked gesture seeks this one even if the
   * page has swapped the player out from under it in the meantime. */
  video: HTMLVideoElement | null
  /* Set once the touch has been taken from the page, so nothing below tries to
   * hand it back half way through. */
  claimed: boolean
  mode: 'idle' | 'scrub' | 'level'
  scrubTo: number | null
  /* Read the first time a drag actually scrubs, not when the finger lands: the
   * description has to be read out of the page to get them, and a tap is not a
   * scrub. */
  chapters: Chapter[] | null
  /* value is what this drag has set so far: the control reads back from the
   * platform, which lags a move behind and still reports the saved value for
   * brightness, so the drag keeps its own number and persists that one. */
  level: { control: LevelControl; base: number; value: number } | null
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
  // The music site is a page of its own -- queue, transport bar, its own player
  // chrome -- and claiming its taps would take all of that away from the
  // listener. Once the picture is fullscreen there is nothing else on the
  // screen, which is exactly the shape the gestures were built for.
  if (doc.location?.hostname === 'music.youtube.com') return !isFullscreenNow(doc)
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
  // The entry side is covered by the click listener in player.ts; leaving goes
  // straight to the document, so the transition hold has to be taken here.
  beginFullscreenTransition(doc)
  // The same goes for the intent that lets the shell turn the window at the tap
  // rather than after its own onHideCustomView (see NouTubeView). Guarded: the
  // web player and the extension have no bridge, an older shell no method, and a
  // document on its own no window at all.
  const win = doc.defaultView
  win?.NouTubeI?.setFullscreenExitIntent?.(win?.NouTubeToken || '')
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

/* Put on <html> while one of our own drags owns the finger, so the stylesheet can
 * hold the page's control layer down under it. Not set for a plain tap: that tap
 * is the page's. */
const GESTURE_CLASS = '_nou_gesture_owns_finger'

/* What a drag does to the page under it: YouTube raises its control overlay on the
 * first touch of the video and keeps it up for its own autohide delay, so a scrub
 * or an edge level is drawn underneath a bar of controls that were never asked
 * for -- two layers answering the same finger. The overlay is held down for the
 * length of the gesture and handed back on the release. */
const setOwnsFinger = (doc: Document, owns: boolean) => {
  doc.documentElement?.classList.toggle(GESTURE_CLASS, owns)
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

  /* Take the touch away from the page. YouTube's own recognisers -- press for
   * double speed, swipe up to leave the player, drag the sheet down -- run on the
   * very same finger, so the events have to stop here rather than reach them.
   * preventDefault also keeps the browser from turning the release into a click,
   * which the page reads as a tap. */
  const claimTouch = (event: TouchEvent) => {
    if (event.cancelable) {
      event.preventDefault()
    }
    event.stopImmediatePropagation()
  }

  const pairsWithLastTap = (x: number, y: number, now: number) =>
    lastTapAt > 0 &&
    now - lastTapAt <= DOUBLE_TAP_MS &&
    Math.abs(x - lastTapX) <= DOUBLE_TAP_DISTANCE_PX &&
    Math.abs(y - lastTapY) <= DOUBLE_TAP_DISTANCE_PX

  /* Would this move be one of ours? The page hears the same finger twice -- as a
   * touch and as a pointer -- and YouTube's gesture layer is built on the pointer
   * ones, so stopping a touch alone stops nothing: the swipe down that opened the
   * desktop site went straight past the block. Both families are answered here,
   * from one decision. */
  const claimsMove = (state: GestureState, dx: number, dy: number) => {
    if (state.claimed || state.mode === 'scrub' || state.mode === 'level') {
      return true
    }
    const ax = Math.abs(dx)
    const ay = Math.abs(dy)
    if (ax <= PREVENT_SCROLL_THRESHOLD_PX && ay <= PREVENT_SCROLL_THRESHOLD_PX) {
      return false
    }
    const options = playerOptions(win)
    if (ax > ay * HORIZONTAL_DOMINANCE_RATIO) {
      return options.scrub
    }
    if (ay > ax * VERTICAL_DOMINANCE_RATIO) {
      // The same two directions the touch handler acts on, not every vertical drag:
      // a finger dragged down the video on the watch page is how the page itself is
      // scrolled to the comments, up while already fullscreen is the page's own. Only
      // the swipe that means something here is taken -- the page's pointer layer is
      // where those other two live.
      const leavesPlayer = !state.startedFullscreen && dy < 0
      const exitsFullscreen = state.startedFullscreen && dy > 0
      return options.fullscreenSwipe && (leavesPlayer || exitsFullscreen)
    }
    return false
  }

  /* A pointer start is only ours when the finger is on the player: this is the same
   * decision the touch handler takes, and taking it here as well means a second tap
   * that lands just below the video, on the seek bar, or in the comment box is left
   * to the page instead of vanishing. */
  const onPointerDown = (event: PointerEvent) => {
    if (event.pointerType !== 'touch' || !event.isPrimary) return
    if (isGesturesBlocked(doc)) return
    if (!playerOptions(win).doubleTapSeek) return
    if (!pairsWithLastTap(event.clientX, event.clientY, Date.now())) return
    // Duck-typed rather than `instanceof Element`: this module also runs under the
    // test DOM, which has no global Element.
    const raw = event.target as { closest?: unknown } | null
    const target = raw && typeof raw.closest === 'function' ? (raw as Element) : null
    if (!target || target.closest(IGNORED_TARGET_SELECTOR)) return
    if (!resolvePlayer(target, event.clientX, event.clientY, doc)) return
    if (event.cancelable) {
      event.preventDefault()
    }
    event.stopImmediatePropagation()
  }

  const onPointerMove = (event: PointerEvent) => {
    if (event.pointerType !== 'touch' || !event.isPrimary) return
    if (!gesture || gesture.cancelled) return
    if (!claimsMove(gesture, event.clientX - gesture.startX, event.clientY - gesture.startY)) {
      return
    }
    if (event.cancelable) {
      event.preventDefault()
    }
    event.stopImmediatePropagation()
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
    // The second tap of a double tap is taken here, at the start of the touch,
    // and not at its release. YouTube's press-for-double-speed arms on touchstart
    // and only lets go on the release it is waiting for; swallowing that release
    // left the player running at 2x, so a burst of skip taps ended up looking
    // like a stuck hold. Taking the touch at the start means the page never arms.
    const claimed = options.doubleTapSeek && pairsWithLastTap(touch.clientX, touch.clientY, Date.now())
    if (claimed) {
      claimTouch(event)
    }
    const width = win.innerWidth || 1
    // The middle of the player, not the whole of it. In fullscreen the sides
    // belong to the brightness and volume drags, and this timer disarms only on a
    // move past HOLD_MAX_MOVE_PX while a level locks at twelve pixels, so a finger
    // resting at an edge used to become 2x and cancel the drag underneath it.
    const rect = player.getBoundingClientRect()
    const zoneLeft = rect.width > 0 ? rect.left : 0
    const zoneWidth = rect.width > 0 ? rect.width : width
    const inHoldZone =
      touch.clientX >= zoneLeft + zoneWidth * HOLD_ZONE_RATIO &&
      touch.clientX <= zoneLeft + zoneWidth * (1 - HOLD_ZONE_RATIO)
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
      video: playback,
      claimed,
      mode: 'idle',
      scrubTo: null,
      chapters: null,
      level: edgeControl ? { control: edgeControl, base: edgeControl.value, value: edgeControl.value } : null,
    }
    gesture = state

    // Armed for every touch on the middle of the picture: it only fires if the
    // finger is still down and still after HOLD_MS, and onTouchMove disarms it the
    // moment the touch turns into a swipe. Switched off, no timer is armed at all.
    // Never on a tap that belongs to a double tap: that finger is on its way up
    // again, and a timer armed here would race its release.
    clearHoldTimer()
    if (options.holdSpeed && inHoldZone && !claimed) {
      holdTimer = win.setTimeout(() => {
        holdTimer = null
        if (gesture !== state || state.cancelled || held) return
        // Only a finger that is still doing nothing may become a speed change; a
        // drag that locked in the meantime already owns it.
        if (state.mode !== 'idle') return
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
        // The page is holding too -- its own press-for-double-speed is armed on the
        // same finger -- and its controls came up with the touch.
        setOwnsFinger(doc, true)
        flashBadge(doc, { shape: 'pill', title: `${HOLD_RATE}×`, ms: 0 })
      }, HOLD_MS)
    }
  }

  /* Chapters for the badge note, read once per gesture and only if a drag turns
   * into a scrub. Off means off: the same switch that governs the fullscreen
   * chips governs this. */
  const chaptersFor = (state: GestureState) =>
    (state.chapters ??= playerOptions(win).chapters
      ? parseChapters(readVideoInfo(win, doc)?.description ?? '', 10)
      : [])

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
        note: scrubNote(to, state.duration, chaptersFor(state)),
      })
      return
    }
    if (state.level) {
      const { control, value } = state.level
      flashBadge(doc, { shape: 'pill', title: `${control.icon} ${control.label(value)}` })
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
    if (event.touches.length !== 1) {
      gesture.cancelled = true
      clearHoldTimer()
      return
    }

    // A gesture that has already picked its job is answered on its own terms. The
    // page swaps players, wrappers and fullscreen elements under a moving finger,
    // and re-asking "is this still the same watch page?" mid-drag is what ended a
    // drag part of the way across the screen. Only an unlocked gesture -- one that
    // could still become a tap or a swipe to somewhere else -- is held to that test.
    if (gesture.mode === 'idle' && !isGestureContextValid(gesture)) {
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
      const upright = Math.abs(dy) >= LEVEL_START_PX && Math.abs(dy) > Math.abs(dx) * HORIZONTAL_DOMINANCE_RATIO
      if (sideways) {
        gesture.mode = 'scrub'
        gesture.scrubTo = gesture.startTime
      } else if (upright && gesture.level) {
        gesture.mode = 'level'
      }
      if (gesture.mode !== 'idle') {
        // A locked drag owns this finger. The hold timer is only disarmed by a move
        // past HOLD_MAX_MOVE_PX, and an edge level locks at LEVEL_START_PX -- twelve
        // -- so a slow brightness drag used to spend 380 ms and turn into 2x speed
        // underneath itself.
        clearHoldTimer()
        setOwnsFinger(doc, true)
      }
    }

    if (gesture.mode === 'scrub') {
      // Held for the length of the drag: the page reads the same sideways travel as
      // a drag on its own sheet (pull it up, shove it aside), and letting the moves
      // through means the video slides out from under a scrub that has already been
      // promised. The release is left alone on purpose, so nothing the page armed
      // on the way down stays armed after the finger lifts.
      claimTouch(event)
      const { to, moved } = scrubTarget(gesture.startTime, dx, win.innerWidth || 1, gesture.duration)
      gesture.scrubTo = to
      // ms: 0 keeps the badge up for the whole drag; the release re-flashes it
      // with a lifetime so it fades on its own.
      flashBadge(doc, {
        shape: 'pill',
        title: `${moved >= 0 ? '+' : '−'}${Math.abs(Math.round(moved))} s`,
        note: scrubNote(to, gesture.duration, chaptersFor(gesture)),
        ms: 0,
      })
      return
    }

    if (gesture.mode === 'level') {
      // Same reason as the scrub: an edge swipe that also reaches the page scrolls
      // the watch sheet up (see more videos) or moves the player behind the level
      // you are changing.
      claimTouch(event)
      const level = gesture.level
      if (!level) {
        return
      }
      const { control, base } = level
      // Up raises, down lowers, over LEVEL_SPAN_PX of travel for the whole range.
      // The threshold is subtracted rather than ignored (see LEVEL_START_PX), and a
      // move that rounds to the value already set is dropped: each brightness step
      // posts a window relayout on the UI thread, so repeating one is exactly the
      // stutter this drag used to have.
      const travel = Math.sign(dy) * (Math.abs(dy) - LEVEL_START_PX)
      const delta = (-travel / LEVEL_SPAN_PX) * (control.max - control.min)
      const value = Math.min(Math.max(Math.round(base + delta), control.min), control.max)
      if (value !== level.value) {
        level.value = value
        control.set(value)
      }
      // Drawn on every move, changed or not: a drag that has run out of range used
      // to answer with nothing at all, so the top and the bottom of the scale read
      // as a drag the player never saw. The badge is one node updated in place.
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
      // Swipe up to leave the player, swipe down out of it: the page runs both of
      // those itself (up opens "see more videos", down drags the sheet back). The
      // finger has already committed to our direction, so it is held from here on.
      claimTouch(event)
    }
  }

  const onTouchEnd = (event: TouchEvent) => {
    const current = gesture
    gesture = null
    clearHoldTimer()
    endHold()
    // Handed back first, on every ending: the overlay belongs to the page, and a
    // drag that ended badly must not leave it held down.
    setOwnsFinger(doc, false)
    if (!current) return

    // A scrub or an edge swipe holds one badge up for the whole gesture, so its
    // release has to hand that badge back to the clock whichever way it ends.
    if (current.mode === 'scrub') {
      const target = current.scrubTo
      // The jump the drag earned belongs to the video it started on. Asking the page
      // again whether this is still the same player would drop the seek exactly when
      // YouTube re-wraps the player -- the badge has already promised the second the
      // viewer is aiming at, so the release lands on that clock. If the element it
      // started on has been taken out of the document, the replacement is the same
      // clip: land the jump there rather than throwing away a drag that already
      // showed its destination.
      const playable = !isGesturesBlocked(doc) && Boolean(current.video?.isConnected || playerVideo(doc))
      if (target !== null && !current.cancelled && playable) {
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
      // The lift still hands the page a click where the thumb left the glass; after
      // a brightness or volume drag that lands as play/pause or a control tap nobody
      // asked for. Same short window the scrub release uses.
      suppressedClicksUntil = Date.now() + 400
      // Written down once, on the release: persisting per move means a synchronous
      // localStorage write on every finger update, which is felt as drag lag.
      current.level?.control.persist?.(current.level.value)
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
      // claimed is the same decision, taken at the start of this touch: the page was
      // stopped there, so this release is ours to answer.
      const isDouble =
        current.claimed ||
        (lastTapAt > 0 &&
          now - lastTapAt <= DOUBLE_TAP_MS &&
          Math.abs(touch.clientX - lastTapX) <= DOUBLE_TAP_DISTANCE_PX &&
          Math.abs(touch.clientY - lastTapY) <= DOUBLE_TAP_DISTANCE_PX)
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
      // Leaving the player also leaves a click behind, and the layout has just been
      // rebuilt around it: take the click rather than let it land on whatever the
      // fullscreen player has under the thumb.
      suppressedClicksUntil = Date.now() + 400
      // On a phone m.youtube reads the same swipe as "go fullscreen" itself. If it
      // got there first, clicking the player's button as well toggles straight back
      // out, so the click is only made while the page is still laid out normally.
      // The intent is marked either way: the shell rotates on that, and the page
      // does not tell it.
      win.NouTubeFsIntent = Date.now()
      if (!getFullscreenElement(doc)) {
        enterFullscreen(doc, win, current.player)
      }
    } else if (current.startedFullscreen && dy >= SWIPE_THRESHOLD_PX) {
      suppressedClicksUntil = Date.now() + 400
      exitFullscreen(doc)
    }
  }

  const onTouchCancel = () => {
    // Cancelled, not released: the platform took the touch away -- a system
    // gesture, the app going to the background. The drag already moved the level,
    // so keep that value, and take the badge down: a badge drawn with ms: 0 has no
    // timer of its own and would sit on the video until something else flashed one.
    const cancelled = gesture
    gesture = null
    clearHoldTimer()
    endHold()
    setOwnsFinger(doc, false)
    if (cancelled && (cancelled.mode === 'level' || cancelled.mode === 'scrub')) {
      cancelled.level?.control.persist?.(cancelled.level.value)
      doc.getElementById('_nou_player_badge')?.remove()
    }
  }

  // The start has to be cancellable: the second tap of a double tap is taken from
  // the page here, before its press-for-double-speed can arm on it.
  doc.addEventListener('touchstart', onTouchStart, { capture: true, passive: false })
  doc.addEventListener('touchmove', onTouchMove, { capture: true, passive: false })
  // The end of a seek tap has to be stoppable, or the page's own double-tap skip
  // lands on top of ours.
  doc.addEventListener('touchend', onTouchEnd, { capture: true, passive: false })
  doc.addEventListener('touchcancel', onTouchCancel, { capture: true, passive: true })
  doc.addEventListener('click', onClick, { capture: true, passive: false })
  // The pointer family: the page's gesture layer runs on these, and one finger
  // arrives as both.
  doc.addEventListener('pointerdown', onPointerDown, { capture: true, passive: false })
  doc.addEventListener('pointermove', onPointerMove, { capture: true, passive: false })

  /* A long press over the video raises Chrome's own sheet, or the system WebView's
   * context menu and text selection, on top of the picture -- and a long press over
   * the video is this app's 2x speed. Nothing in the player has a use for the
   * platform's long-press UI, so it is refused there and nowhere else: the rest of
   * the page keeps its own menus. */
  const onPlayerLongPress = (event: Event) => {
    // Duck-typed rather than instanceof: the page's element classes are not the
    // shell's, and a bare Element check throws where the global is missing.
    const target = event.target as Element | null
    if (!target || typeof target.closest !== 'function') {
      return
    }
    // While the rate is held the finger is by definition on the player, even if the
    // event's target has moved up to the container.
    if (!held && !target.closest(PLAYER_AREA_SELECTOR)) {
      return
    }
    if (event.cancelable) {
      event.preventDefault()
    }
  }
  for (const type of LONG_PRESS_EVENTS) {
    doc.addEventListener(type, onPlayerLongPress, { capture: true, passive: false })
  }

  return () => {
    gesture = null
    clearHoldTimer()
    endHold()
    setOwnsFinger(doc, false)
    suppressedClicksUntil = 0
    doc.removeEventListener('touchstart', onTouchStart, { capture: true })
    doc.removeEventListener('touchmove', onTouchMove, { capture: true })
    doc.removeEventListener('touchend', onTouchEnd, { capture: true })
    doc.removeEventListener('touchcancel', onTouchCancel, { capture: true })
    doc.removeEventListener('click', onClick, { capture: true })
    doc.removeEventListener('pointerdown', onPointerDown, { capture: true })
    doc.removeEventListener('pointermove', onPointerMove, { capture: true })
    for (const type of LONG_PRESS_EVENTS) {
      doc.removeEventListener(type, onPlayerLongPress, { capture: true })
    }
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
