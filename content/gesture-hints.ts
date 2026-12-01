/*
 * The player's gestures are invisible: nothing on a YouTube watch page suggests
 * that swiping up makes it fullscreen, or that a double tap on a side skips ten
 * seconds, so the only people who find them are the ones who already knew.
 *
 * A hint that is always there is a hint that has become furniture, so this shows
 * itself twice in the life of the install and then never again -- which is why
 * the two showings teach two different things: the first covers the swipes that
 * enter and leave fullscreen, the second the gestures inside the player. Five
 * lines in one card would be a wall of text nobody reads. It is Android only,
 * because the gestures are: on iOS the fullscreen path is different, and on
 * desktop there is no touchscreen to swipe.
 */
import { playerOptions } from './player-options'

/* content/noutube.ts dispatches this when the shell pushes a snapshot. Spelled out
 * rather than imported: that module builds page utilities at import time and cannot
 * load outside a webview. */
const SETTINGS_EVENT = 'noutube:settings'

const STORAGE_KEY = 'neotube.gestureHints'
const RESET_KEY = 'neotube.gestureHintsReset'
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
export function gestureHintDue(timesShown: number, isAndroid: boolean, pathname: string, shownThisSession: boolean) {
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

function readResetAt(): number {
  try {
    const value = Number(localStorage.getItem(RESET_KEY))
    return Number.isFinite(value) && value > 0 ? value : 0
  } catch {
    return 0
  }
}

function writeResetAt(value: number) {
  try {
    localStorage.setItem(RESET_KEY, String(value))
  } catch {}
}

/* Settings' "show the hints again" bumps a timestamp; the page compares it with
 * the one it last acted on, so one bump clears the count once and not on every
 * settings push that follows. */
export function shouldResetHints(storedResetAt: number, incomingResetAt: number) {
  return incomingResetAt > 0 && incomingResetAt > storedResetAt
}

/* Which card this showing is. Two showings, two lessons, in the order someone
 * meets them: getting into the player, then what the player can do. */
export type HintStage = 'navigation' | 'player'

export function hintStageFor(timesShown: number): HintStage | undefined {
  if (timesShown <= 0) {
    return 'navigation'
  }
  return timesShown === 1 ? 'player' : undefined
}

/* Each line names the switch that teaches it, so a card only ever offers what the
 * player will actually do: turning off the scrub must not leave a lesson about it
 * on screen. Both fullscreen swipes are one behaviour -- one switch, two
 * directions. */
type HintSwitch = 'fullscreenSwipe' | 'scrub' | 'doubleTapSeek' | 'holdSpeed'

const stageLines: Record<HintStage, { glyph: string; key: string; fallback: string; option: HintSwitch }[]> = {
  navigation: [
    { glyph: '↑', key: 'swipeUp', fallback: 'Swipe up for fullscreen', option: 'fullscreenSwipe' },
    { glyph: '↓', key: 'swipeDown', fallback: 'Swipe down to leave fullscreen', option: 'fullscreenSwipe' },
  ],
  player: [
    { glyph: '↔', key: 'dragScrub', fallback: 'Drag across to scrub', option: 'scrub' },
    { glyph: '≫', key: 'doubleTap', fallback: 'Double tap a side to skip 10 seconds', option: 'doubleTapSeek' },
    { glyph: '2×', key: 'holdSpeed', fallback: 'Hold to speed up 2x', option: 'holdSpeed' },
  ],
}

export function hintLines(win: Window, stage: HintStage) {
  const strings = (win as { NouTubeStrings?: Record<string, string> }).NouTubeStrings
  const options = playerOptions(win)
  return stageLines[stage]
    .filter((line) => options[line.option])
    .map((line) => `${line.glyph} ${strings?.[line.key] || line.fallback}`)
}

function buildHint(win: Window, stage: HintStage) {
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

  for (const line of hintLines(win, stage)) {
    const row = doc.createElement('div')
    // textContent, not innerHTML: the sentence is the app's, but it arrives over
    // the bridge and this element is in the page.
    row.textContent = line
    host.append(row)
  }
  return host
}

export function installGestureHints(win: Window = window) {
  const host = win as Window & { __noutubeGestureHintsInit?: boolean }
  if (host.__noutubeGestureHintsInit) {
    return
  }
  host.__noutubeGestureHintsInit = true

  let shownThisSession = false
  let lastLocation = win.location.pathname + win.location.search
  let dismissHint: (() => void) | null = null

  const show = (stage: HintStage) => {
    if (!win.document.body) {
      return
    }
    const hint = buildHint(win, stage)
    const dismiss = () => {
      if (!hint.isConnected) {
        return
      }
      if (dismissHint === dismiss) {
        dismissHint = null
      }
      hint.style.opacity = '0'
      win.setTimeout(() => hint.remove(), 300)
    }
    dismissHint = dismiss
    hint.addEventListener('click', dismiss)
    win.document.body.appendChild(hint)
    writeShown(readShown() + 1)
    win.setTimeout(dismiss, VISIBLE_MS)
  }

  const attempt = () => {
    // Switched off in settings: nothing is shown and nothing is counted, so
    // turning the hints back on later still starts from the first lesson.
    if (!playerOptions(win).hints) {
      return
    }
    const isAndroid = Boolean((win as any).isAndroid)
    const shown = readShown()
    if (!gestureHintDue(shown, isAndroid, win.location.pathname, shownThisSession)) {
      return
    }
    const stage = hintStageFor(shown)
    if (!stage) {
      return
    }
    shownThisSession = true
    // Every gesture this card would name is switched off. That is not a showing:
    // the count stays where it is, so switching one back on still earns its card.
    if (!hintLines(win, stage).length) {
      return
    }
    show(stage)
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

  // The two lifecycle moments Settings owns: switching the hints off takes a card
  // that is already on screen with it, and "show them again" hands this page a new
  // reset stamp, which is the only way to forget a count kept per webview.
  win.addEventListener(SETTINGS_EVENT, () => {
    const options = playerOptions(win)
    if (!options.hints) {
      dismissHint?.()
      return
    }
    if (shouldResetHints(readResetAt(), options.hintsResetAt)) {
      writeResetAt(options.hintsResetAt)
      try {
        win.localStorage.removeItem(STORAGE_KEY)
      } catch {}
      shownThisSession = false
      win.setTimeout(attempt, 600)
    }
  })
}
