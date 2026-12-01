/*
 * The description is the one part of a watch page with no visible door. On a
 * phone it hides behind a 36×18 px "more" at the end of a grey line, and in
 * fullscreen it is unreachable at all: the sheet YouTube would open is drawn on
 * the page, outside the fullscreen element, so it never appears.
 *
 * One reader covers both places: the same card, the whole text, selectable and
 * scrollable, opened from the collapsed line or from the fullscreen panel.
 */
import { parseChapters } from '../lib/seek'
import { overlayHost } from './overlay'
import { seekTo } from './seek'
import { nouPolicy } from './utils'
import { getVideoInfoStrings, readVideoInfo } from './video-info'

const panelId = '_nou_desc_panel'
const scrimId = '_nou_desc_scrim'
const copiedMs = 1400

// The only selectors that lead to a collapsed description. YouTube renders the
// mobile one as a span inside this custom element; the second is the desktop
// layout's collapsed inline expander.
const triggerSelector = [
  '.ytVideoSubtitleViewModelShowMore',
  'ytm-expandable-video-description-body-renderer .more-button',
].join(', ')

export function closeDescriptionPanel(doc: Document = document) {
  doc.getElementById(panelId)?.remove()
  doc.getElementById(scrimId)?.remove()
}

/*
 * The panel belongs to whichever root is on screen: in fullscreen only the
 * fullscreen element's subtree is rendered, so a card appended to <body> would be
 * invisible there. role="dialog" is not decoration -- content/player-gestures.ts
 * ignores touches on dialogs, which is what keeps a swipe inside the text from
 * being read as "swipe down to leave fullscreen".
 */
export function openDescriptionPanel(win: Window = window, doc: Document = win.document): boolean {
  const info = readVideoInfo(win, doc)
  if (!info) {
    return false
  }
  closeDescriptionPanel(doc)

  const strings = getVideoInfoStrings(win)
  const scrim = doc.createElement('div')
  scrim.id = scrimId
  const panel = doc.createElement('div')
  panel.id = panelId
  panel.setAttribute('role', 'dialog')
  panel.setAttribute('aria-label', strings.description)
  panel.innerHTML = nouPolicy.createHTML(/* HTML */ `
    <div class="_nou_desc_head">
      <span class="_nou_desc_heading"></span>
      <button type="button" class="_nou_desc_close" id="_nou_desc_close"></button>
    </div>
    <div class="_nou_desc_body" tabindex="0">
      <h2 class="_nou_desc_title" id="_nou_desc_title"></h2>
      <p class="_nou_desc_meta" id="_nou_desc_meta"></p>
      <p class="_nou_desc_text" id="_nou_desc_text"></p>
      <div class="_nou_desc_chapters" id="_nou_desc_chapters"></div>
    </div>
    <div class="_nou_desc_foot">
      <button type="button" class="_nou_desc_button" id="_nou_desc_copy"></button>
    </div>
  `)

  const setText = (selector: string, value: string) => {
    const element = panel.querySelector<HTMLElement>(selector)
    if (element) {
      // textContent, not innerHTML: the description is page data and carries the
      // author's markup, links and all.
      element.textContent = value
    }
  }
  setText('._nou_desc_heading', strings.description)
  setText('#_nou_desc_title', info.title)
  setText('#_nou_desc_meta', [info.channel, info.views].filter(Boolean).join(' · '))
  setText('#_nou_desc_text', info.description)
  setText('#_nou_desc_copy', strings.copy)

  /*
   * Chapter stamps as buttons. Authors write "0:12 Intro" expecting a clickable
   * list; the card rendered it as one dead block of text. Only stamps found in
   * the real description are offered, and the jump closes the card the way a tap
   * on the video would.
   */
  const chapters = parseChapters(info.description)
  const chapterBox = panel.querySelector<HTMLElement>('#_nou_desc_chapters')
  if (!chapters.length) {
    chapterBox?.remove()
  } else if (chapterBox) {
    for (const chapter of chapters) {
      const button = doc.createElement('button')
      button.type = 'button'
      button.setAttribute('aria-label', chapter.label ? `${chapter.clock} ${chapter.label}` : chapter.clock)
      const clock = doc.createElement('span')
      clock.textContent = chapter.clock
      button.append(clock)
      if (chapter.label) {
        const label = doc.createElement('b')
        label.textContent = chapter.label
        button.append(label)
      }
      button.addEventListener('click', () => {
        if (seekTo(doc, chapter.seconds)) {
          closeDescriptionPanel(doc)
        }
      })
      chapterBox.append(button)
    }
  }

  const close = panel.querySelector<HTMLButtonElement>('#_nou_desc_close')
  if (close) {
    close.textContent = '×'
    close.setAttribute('aria-label', strings.close)
    close.addEventListener('click', () => closeDescriptionPanel(doc))
  }

  const copy = panel.querySelector<HTMLButtonElement>('#_nou_desc_copy')
  copy?.addEventListener('click', () => {
    const text = [info.title, info.channel, '', info.description]
      .filter((part, index) => part || index === 2)
      .join('\n')
    Promise.resolve(win.navigator.clipboard?.writeText(text))
      .then(() => {
        if (!copy) {
          return
        }
        copy.textContent = strings.copied
        win.setTimeout(() => {
          copy.textContent = strings.copy
        }, copiedMs)
      })
      .catch(() => {})
  })

  scrim.addEventListener('click', () => closeDescriptionPanel(doc))
  /*
   * Both surfaces sit over the page, and the page listens on document: a tap on
   * the card would otherwise reach YouTube's tap-to-pause and its own sheet.
   * Bubbling phase, so the buttons inside have already run.
   */
  for (const type of ['click', 'pointerdown', 'pointerup', 'touchstart', 'touchend', 'wheel'] as const) {
    panel.addEventListener(type, (event) => event.stopPropagation())
    scrim.addEventListener(type, (event) => event.stopPropagation())
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      closeDescriptionPanel(doc)
      win.removeEventListener('keydown', onKeyDown)
    }
  }
  win.addEventListener('keydown', onKeyDown)

  overlayHost(doc).append(scrim, panel)
  return true
}

/*
 * Tapping "more" is meant to open YouTube's own sheet, which on this app is a
 * cramped modal that cannot be read in fullscreen. Intercept it only when a
 * reader can actually be built: if the page has no description to hand, the tap
 * falls through to YouTube and behaves exactly as before.
 */
export function installDescriptionShortcut(win: Window = window) {
  const root = win as Window & { __noutubeDescriptionInit?: boolean }
  if (root.__noutubeDescriptionInit) {
    return
  }
  root.__noutubeDescriptionInit = true

  const onClick = (event: MouseEvent) => {
    const target = event.target
    if (!(target instanceof Element)) {
      return
    }
    if (!target.closest(triggerSelector)) {
      return
    }
    if (!openDescriptionPanel(win)) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
  }

  // Capture, because YouTube's handler is on a container of the same element and
  // fires on the way up.
  win.document.addEventListener('click', onClick, true)
}
