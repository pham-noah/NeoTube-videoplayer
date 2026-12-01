/*
 * Which of the watch page's gestures are switched on.
 *
 * The shell pushes the app's settings into the page on every change --
 * `window.NouTube.setSettings` plus 'nou:settings' in localStorage -- and the
 * webview rarely reloads, so each feature asks here at the moment it acts
 * rather than at install time. Flipping a switch has to take effect on the
 * player that is already open.
 */
export interface PlayerOptions {
  /** Master switch: off means no swipe, tap or hold of ours reaches the page. */
  gestures: boolean
  /** Swipe up to enter fullscreen and down to leave it. */
  fullscreenSwipe: boolean
  doubleTapSeek: boolean
  scrub: boolean
  edgeLevels: boolean
  holdSpeed: boolean
  /** The chapter row in the fullscreen controls panel. */
  chapters: boolean
  /** The two cards that teach the gestures, shown once each per install. */
  hints: boolean
  /*
   * Bumped by Settings' "show the hints again". The page keeps its own count of
   * showings per webview, so the reset has to travel with the settings and not as
   * a script: split view and the desktop tabs each hold their own page.
   */
  hintsResetAt: number
}

/* Absent means on: an install that never touched these switches has to behave
 * exactly as it did before they existed. */
const flag = (value: unknown) => (typeof value === 'boolean' ? value : true)

function readStoredSettings(win: Window) {
  try {
    const raw = win.localStorage.getItem('nou:settings')
    const parsed = raw ? JSON.parse(raw) : undefined
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : undefined
  } catch {
    return undefined
  }
}

export function playerOptions(win: Window = window): PlayerOptions {
  // The bridge object wins when the shell has it: it is updated in place, while
  // localStorage is only rewritten on the same push and can lag a render behind.
  const settings = (win.NouTube?.getSettings?.() ?? readStoredSettings(win) ?? {}) as Record<string, unknown>
  const gestures = flag(settings.playerGestures)
  const resetAt = Number(settings.gestureHintsResetAt)
  return {
    gestures,
    // A gesture that is switched off must not take the tap, the drag or the
    // long press with it: the page's own controls sit underneath and get them.
    fullscreenSwipe: gestures && flag(settings.gestureFullscreenSwipe),
    doubleTapSeek: gestures && flag(settings.gestureDoubleTapSeek),
    scrub: gestures && flag(settings.gestureScrub),
    edgeLevels: gestures && flag(settings.gestureEdgeLevels),
    holdSpeed: gestures && flag(settings.gestureHoldSpeed),
    chapters: flag(settings.watchChapters),
    // Teaching a gesture that is switched off would be a hint for something the
    // player will not do.
    hints: gestures && flag(settings.gestureHints),
    hintsResetAt: Number.isFinite(resetAt) && resetAt > 0 ? resetAt : 0,
  }
}
