/*
 * Draws NeoTube's watch state onto YouTube's own feed.
 *
 * YouTube will happily show you the video you watched to the end an hour ago as
 * though it were new. The app already knows better, so the rows say so: finished
 * ones go grey with a tick, half-watched ones get the red bar and the same
 * "N min left" the library uses.
 *
 * The data arrives as a global written before the page loads, and can be replaced
 * at any time through window.__neotubeApplyWatchMarks -- the app pushes a fresh
 * map whenever history changes, so a video finished in a tab is marked on the
 * feed you come back to without a reload.
 */
import { feedMarkFor, type FeedMark, type WatchMark } from '../lib/watch-marks'
import { getVideoIdFromUrl } from '../lib/video-id'

/*
 * Checked against the live pages rather than guessed: the mobile site wraps every
 * video row in ytm-video-with-context-renderer (home, search, related), while the
 * desktop markup uses a different tag per surface -- home grid, search, sidebar.
 * Missing one leaves a whole page unmarked.
 */
/*
 * The bar goes on the picture, not on the row: a row is picture plus title plus
 * meta, so a bar pinned to its bottom reads as an underline under the text. These
 * are the thumbnail containers YouTube itself hangs its own overlays on, one per
 * markup generation.
 */
const THUMB_SELECTOR =
  'a.media-item-thumbnail-container, a#thumbnail, ytd-thumbnail, ytm-thumbnail-cover, .ytThumbnailViewModelHost'

const ITEM_SELECTOR = [
  'ytm-video-with-context-renderer',
  'ytd-rich-item-renderer',
  'ytd-video-renderer',
  'ytd-compact-video-renderer',
  'ytd-grid-video-renderer',
].join(', ')
const STYLE_ID = 'neotube-feed-marks'

const CSS = `
/* Both the tick and the bar are positioned against the row, so the row itself has
   to be the containing block -- on a finished row the tick landed at the page
   corner instead of on the thumbnail until this covered both attributes. */
[data-nt-done],
[data-nt-progress] {
  position: relative;
}
[data-nt-progress]::after {
  content: '';
  position: absolute;
  left: 0;
  bottom: 0;
  height: 3px;
  width: var(--nt-progress, 0%);
  background: #ff0033;
  z-index: 2;
  border-radius: 2px;
}
/* The grey goes on the whole row, not on the img inside the thumbnail: on the
   live mobile page the picture is painted by a preview layer that is a sibling of
   the thumbnail link, so a filter on the link's own img changed nothing on screen. */
[data-nt-row-done] {
  filter: grayscale(1) brightness(0.72);
}
[data-nt-done]::before {
  content: '✓';
  position: absolute;
  top: 4px;
  left: 4px;
  z-index: 3;
  background: rgba(0, 0, 0, 0.78);
  color: #fff;
  font-size: 11px;
  line-height: 1;
  padding: 3px 5px;
  border-radius: 6px;
}
`

function readMarks(win: Window): Record<string, WatchMark> {
  const marks = (win as any).NouTubeWatchMarks
  return marks && typeof marks === 'object' ? marks : {}
}

function clearRow(row: Element) {
  row.removeAttribute('data-nt-done')
  row.removeAttribute('data-nt-progress')
  ;(row as HTMLElement).style.removeProperty('--nt-progress')
}

function applyToRow(row: Element, mark: FeedMark) {
  if (mark.kind === 'done') {
    row.setAttribute('data-nt-done', '1')
    row.removeAttribute('data-nt-progress')
    ;(row as HTMLElement).style.removeProperty('--nt-progress')
  } else {
    row.setAttribute('data-nt-progress', '1')
    ;(row as HTMLElement).style.setProperty('--nt-progress', `${mark.percent}%`)
    row.removeAttribute('data-nt-done')
  }
}

export function decorateFeedRows(doc: Document, marks: Record<string, WatchMark>) {
  let marked = 0
  for (const row of Array.from(doc.querySelectorAll(ITEM_SELECTOR))) {
    const anchor = row.querySelector('a[href*="watch?v="]')
    const id = anchor ? getVideoIdFromUrl(anchor.getAttribute('href') || '') : ''
    const mark = id ? feedMarkFor(marks[id]) : null
    // Rows are recycled by YouTube's infinite scroll, and the mark may have been
    // written on either the row or its thumbnail depending on the markup that was
    // there at the time: clear both before painting the current state.
    for (const painted of Array.from(row.querySelectorAll('[data-nt-done], [data-nt-progress]'))) {
      clearRow(painted)
    }
    row.removeAttribute('data-nt-row-done')
    if (!mark) {
      continue
    }
    applyToRow(row.querySelector(THUMB_SELECTOR) ?? row, mark)
    if (mark.kind === 'done') {
      row.setAttribute('data-nt-row-done', '1')
    }
    marked += 1
  }
  return marked
}

export function installFeedMarks(win: Window = window) {
  const root = win as Window & { __noutubeFeedMarksInit?: boolean }
  if (root.__noutubeFeedMarksInit) {
    return
  }
  root.__noutubeFeedMarksInit = true

  const doc = win.document
  if (!doc.getElementById(STYLE_ID)) {
    const style = doc.createElement('style')
    style.id = STYLE_ID
    style.textContent = CSS
    doc.head?.appendChild(style)
  }

  let pending = 0
  const paint = () => {
    pending = 0
    decorateFeedRows(doc, readMarks(win))
  }
  // The feed streams in a row at a time; painting on each mutation would repaint
  // the whole list dozens of times while scrolling.
  const schedule = () => {
    if (!pending) {
      pending = win.setTimeout(paint, 150)
    }
  }

  ;(win as any).__neotubeApplyWatchMarks = (marks: Record<string, WatchMark>) => {
    ;(win as any).NouTubeWatchMarks = marks
    schedule()
  }

  paint()

  const observer = new MutationObserver(schedule)
  const start = () => {
    if (doc.body) {
      observer.observe(doc.body, { childList: true, subtree: true })
      schedule()
    }
  }
  if (doc.body) {
    start()
  } else {
    doc.addEventListener('DOMContentLoaded', start, { once: true })
  }
}
