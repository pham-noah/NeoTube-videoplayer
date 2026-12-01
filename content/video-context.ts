import { emit } from './utils'

/*
 * A long press on a feed video opens the app's own sheet: download, queue,
 * bookmark, share.
 *
 * The kebab button on a YouTube row already gets those items (see menu.ts), but
 * that button is a 24px target in the corner of a row, and a long press on the
 * thumbnail -- the gesture people actually make -- did nothing in this webview.
 *
 * The press has to be watched here rather than left to YouTube: its sheet would
 * be answered by its own handlers, and half of what this sheet offers (queue,
 * bookmark, download) is not YouTube's to do. The click that ends a long press
 * is swallowed once, so a press that opened the sheet does not also navigate.
 */

const HOLD_MS = 500
const MOVE_TOLERANCE_PX = 10

// Rows that stand for one video. The watch page's own player is not in this
// list on purpose: a long press there belongs to the video, not to a menu.
const ITEM_SELECTOR = [
  'ytm-video-with-context-renderer',
  'ytm-video-card-renderer',
  'ytm-media-item',
  'ytm-compact-video-renderer',
  'ytm-playlist-video-renderer',
  'ytm-rich-item-renderer',
  'yt-lockup-metadata-view-model',
  'ytd-video-renderer',
  'ytd-grid-video-renderer',
].join(',')

type VideoContext = { url: string; videoId: string; title: string; channel?: string }

function describeVideo(item: HTMLElement): VideoContext | undefined {
  const anchor =
    item.querySelector<HTMLAnchorElement>('a[href*="watch?v="]') ||
    item.closest<HTMLAnchorElement>('a[href*="watch?v="]')
  const href = anchor?.getAttribute('href')
  if (!href) {
    return undefined
  }
  let url: URL
  try {
    url = new URL(href, location.origin)
  } catch {
    return undefined
  }
  const videoId = url.searchParams.get('v')
  if (!videoId) {
    return undefined
  }
  // A playlist position rides along in pp/list/index and would reopen the row
  // inside whatever playlist it was offered from.
  ;['pp', 'list', 'index', 'start_radio'].forEach((param) => url.searchParams.delete(param))
  const title =
    item.querySelector('h3')?.textContent?.trim() ||
    item.querySelector('h4')?.textContent?.trim() ||
    item.querySelector('#video-title')?.textContent?.trim() ||
    ''
  const channel =
    item.querySelector<HTMLAnchorElement>('a[href^="/@"],a[href^="/channel/"]')?.textContent?.trim() || undefined
  return { url: url.href, videoId, title, channel }
}

export function installVideoContextMenu() {
  if (!window.NouTubeI || isEmbeddedMusicOrFrame()) {
    return
  }

  let timer: number | undefined
  let startX = 0
  let startY = 0
  let held = false

  const clearTimer = () => {
    if (timer !== undefined) {
      window.clearTimeout(timer)
      timer = undefined
    }
  }

  document.addEventListener(
    'pointerdown',
    (event) => {
      if (event.pointerType === 'mouse') {
        // A mouse has a right button; this gesture is for fingers only.
        return
      }
      const target = event.target as HTMLElement | null
      const item = target?.closest<HTMLElement>(ITEM_SELECTOR)
      if (!item) {
        return
      }
      startX = event.clientX
      startY = event.clientY
      held = false
      clearTimer()
      timer = window.setTimeout(() => {
        timer = undefined
        const video = describeVideo(item)
        if (!video) {
          return
        }
        held = true
        emit('video-context', video)
      }, HOLD_MS)
    },
    true,
  )

  document.addEventListener(
    'pointermove',
    (event) => {
      if (timer === undefined) {
        return
      }
      if (
        Math.abs(event.clientX - startX) > MOVE_TOLERANCE_PX ||
        Math.abs(event.clientY - startY) > MOVE_TOLERANCE_PX
      ) {
        // A scroll that began on a row is not a press on it.
        clearTimer()
      }
    },
    true,
  )

  const endPress = () => {
    clearTimer()
  }
  document.addEventListener('pointerup', endPress, true)
  document.addEventListener('pointercancel', endPress, true)

  document.addEventListener(
    'click',
    (event) => {
      if (!held) {
        return
      }
      held = false
      event.preventDefault()
      event.stopPropagation()
    },
    true,
  )

  // Chrome raises its own sheet for a long press on a link, and the system
  // WebView raises a context menu of its own; either one under the app's sheet
  // is a second answer to the same gesture. On a row the press is always the
  // app's, even when the browser's menu arrives before the timer does.
  document.addEventListener(
    'contextmenu',
    (event) => {
      if (held || timer !== undefined) {
        event.preventDefault()
        return
      }
      const target = event.target as HTMLElement | null
      if (target?.closest?.(ITEM_SELECTOR)) {
        event.preventDefault()
      }
    },
    true,
  )

  // The same press must not start a text selection or a link drag on the row
  // underneath, which would leave the selection handles on screen under a sheet.
  const blockRowGesture = (event: Event) => {
    const target = event.target as HTMLElement | null
    if (held || (timer !== undefined && target?.closest?.(ITEM_SELECTOR))) {
      event.preventDefault()
    }
  }
  document.addEventListener('selectstart', blockRowGesture, true)
  document.addEventListener('dragstart', blockRowGesture, true)
}

function isEmbeddedMusicOrFrame() {
  return document.location.host === 'music.youtube.com' || window !== window.top
}
