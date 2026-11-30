/*
 * The player's swipe gestures are invisible: nothing on a YouTube watch page
 * suggests that swiping up makes it fullscreen, so the only people who find it
 * are the ones who already knew.
 *
 * A hint that is always there is a hint that has become furniture, so this shows
 * itself twice in the life of the install and then never again. It is Android
 * only, because the gestures are: on iOS the fullscreen path is different, and
 * on desktop there is no touchscreen to swipe.
 */
const STORAGE_KEY = 'neotube.gestureHints'
const MAX_SHOWS = 2
const VISIBLE_MS = 7000

export function shouldShowGestureHints(timesShown: number, isAndroid: boolean, pathname: string) {
  if (!isAndroid || timesShown >= MAX_SHOWS) {
    return false
  }
  // Shorts uses the same swipes to move between videos, so the hint would be
  // teaching the wrong thing there.
  return pathname.startsWith('/watch')
}

/*
 * Whether to show it now.
 *
 * `shownThisSession` matters because the app's webview rarely reloads: the page
 * the script was injected into is usually the feed, and the video the person
 * actually opens arrives later, without a page load. Watching the address is the
 * only way to catch that -- and once the player has been hinted at, moving from
 * one video to the next must not hint again.
 */
export function gestureHintDue(
  timesShown: number,
  isAndroid: boolean,
  pathname: string,
  shownThisSession: boolean,
) {
  return !shownThisSession && shouldShowGestureHints(timesShown, isAndroid, pathname)
}

function readShown(): number {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const value = Number(raw)
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
  } catch {
    return MAX_SHOWS
  }
}

function writeShown(value: number) {
  try {
    localStorage.setItem(STORAGE_KEY, String(value))
  } catch {}
}

function buildHint(win: Window) {
  const doc = win.document
  const host = doc.createElement('div')
  host.setAttribute('data-neotube-gesture-hint', '')
  // Inline, because this has to look right before the app's CSS can arrive.
  host.style.cssText = [
    'position:fixed',
    // Centred by margins rather than by left:50% + translate: a fixed box sized
    // from left:50% only has half the screen to lay text out in, so the second
    // line wrapped with room to spare.
    'left:0',
    'right:0',
    // Over the middle of the picture rather than above the bottom chrome: the
    // app's own header can sit at either edge, and the related list starts right
    // where a bottom-anchored hint used to land.
    'top:46%',
    'width:fit-content',
    'margin:0 auto',
    'transform:translateY(-50%)',
    'max-width:320px',
    'z-index:2147483647',
    'background:rgba(0,0,0,.82)',
    'color:#fff',
    'border-radius:14px',
    'padding:10px 14px',
    'font:500 13px/1.5 system-ui,-apple-system,sans-serif',
    'text-align:center',
    'pointer-events:auto',
    'transition:opacity .25s ease',
  ].join(';')

  const up = doc.createElement('div')
  up.textContent = `↑ ${navigateLabel(win, 'swipeUp')}`
  const down = doc.createElement('div')
  down.textContent = `↓ ${navigateLabel(win, 'swipeDown')}`
  host.append(up, down)
  return host
}

/*
 * Copy comes from the app, not from here: the content bundle is built once and
 * shipped inside the app, so it cannot translate itself.
 */
function navigateLabel(win: Window, key: 'swipeUp' | 'swipeDown') {
  const strings = (win as any).NouTubeStrings
  const fallback = key === 'swipeUp' ? 'Swipe up for fullscreen' : 'Swipe down to leave fullscreen'
  return (strings && strings[key]) || fallback
}

export function installGestureHints(win: Window = window) {
  const host = win as Window & { __noutubeGestureHintsInit?: boolean }
  if (host.__noutubeGestureHintsInit) {
    return
  }
  host.__noutubeGestureHintsInit = true

  let shownThisSession = false
  let lastLocation = win.location.pathname + win.location.search

  const show = () => {
    if (!win.document.body) {
      return
    }
    const hint = buildHint(win)
    const dismiss = () => {
      hint.style.opacity = '0'
      win.setTimeout(() => hint.remove(), 300)
    }
    hint.addEventListener('click', dismiss)
    win.document.body.appendChild(hint)
    writeShown(readShown() + 1)
    win.setTimeout(dismiss, VISIBLE_MS)
  }

  const attempt = () => {
    const isAndroid = Boolean((win as any).isAndroid)
    if (!gestureHintDue(readShown(), isAndroid, win.location.pathname, shownThisSession)) {
      return
    }
    shownThisSession = true
    show()
  }

  // The player needs a moment to exist; a hint over a black screen teaches
  // nothing.
  win.setTimeout(attempt, 2500)

  // YouTube navigates inside one document, so the page that loads this script is
  // usually the feed and the watch page arrives afterwards. Listen for its own
  // event name, and keep a cheap path check as a fallback for the days that event
  // is renamed: comparing two short strings once a second costs nothing.
  win.addEventListener('yt-navigate-finish', attempt)
  win.setInterval(() => {
    const location = win.location.pathname + win.location.search
    if (location !== lastLocation) {
      lastLocation = location
      // The player mounts a beat after the address changes.
      win.setTimeout(attempt, 1200)
    }
  }, 1000)
}
