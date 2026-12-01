/* Fullscreen is not one flag on a phone. `document.fullscreenElement` covers the
 * standard Fullscreen API; the video element keeps its own session on iOS and on
 * some Android system WebViews, where the document stays null; and the native
 * shell knows before either of them, because it is what rotates the activity and
 * attaches the player view. The shell publishes that as
 * window.NouTubeFullscreenActive (see NouTubeView.onShowCustomView), which is
 * what makes the forced rotation safe to react to: the rotation lands while the
 * page is still finishing its own transition. */

export type FullscreenVideo = HTMLVideoElement & {
  webkitEnterFullscreen?: () => void
  webkitExitFullscreen?: () => void
  webkitDisplayingFullscreen?: boolean
}

type FullscreenWindow = { NouTubeFullscreenActive?: boolean }

export function getFullscreenElement(doc: Document): Element | null {
  return (
    doc.fullscreenElement ||
    (doc as unknown as { webkitFullscreenElement?: Element | null }).webkitFullscreenElement ||
    null
  )
}

/* The player's own video, which is the element that goes fullscreen by itself on
 * iOS and on some Android system WebViews. */
export function getFullscreenVideo(doc: Document): FullscreenVideo | null {
  return (doc.querySelector('video.html5-main-video') || doc.querySelector('video')) as FullscreenVideo | null
}

/* The shell's view of the session, true for as long as its fullscreen container
 * is attached. Absent on shells older than the flag, hence undefined. */
export function isNativeFullscreenActive(win: FullscreenWindow): boolean {
  return win.NouTubeFullscreenActive === true
}

/* What the page can see on its own. Gestures compare this as a state captured at
 * touch start, so it deliberately leaves the shell's flag out: the shell only
 * adds knowledge the page does not have yet, not a different answer later. */
export function isFullscreenNow(doc: Document): boolean {
  if (getFullscreenElement(doc)) return true
  return Boolean(getFullscreenVideo(doc)?.webkitDisplayingFullscreen)
}

/* Whether a fullscreen session is running at all -- the page's own, the video
 * element's, or the one the shell forced. Orientation handlers run in the window
 * between the rotation and the page's transition, which is exactly when only the
 * shell knows. */
export function isFullscreenSession(doc: Document, win: FullscreenWindow): boolean {
  return isFullscreenNow(doc) || isNativeFullscreenActive(win)
}
