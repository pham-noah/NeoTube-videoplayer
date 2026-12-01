import { afterAll, beforeEach, describe, expect, test } from 'bun:test'
import { parseHTML } from 'linkedom'

/*
 * The fullscreen panel is a page-global module: `content/utils.ts` reads
 * `window.trustedTypes` while it loads, so the globals have to exist before the
 * import, not before the first test. Everything here is therefore set up once and
 * the DOM is reset between tests instead of the module being re-imported.
 */
const html = `
  <html>
    <body>
      <div id="player-container-id">
        <div id="player-control-container"></div>
        <div id="movie_player">
          <video></video>
          <div class="ytp-progress-bar-container"></div>
        </div>
      </div>
    </body>
  </html>
`
const { document, window } = parseHTML(html)
const playerContainer = document.getElementById('player-container-id')!

Object.defineProperty(window, 'innerWidth', { value: 412, configurable: true })
Object.defineProperty(window, 'innerHeight', { value: 915, configurable: true })
Object.defineProperty(document, 'fullscreenElement', { value: playerContainer, configurable: true })
// `content/utils.ts` reads document.location while it loads.
Object.defineProperty(document, 'location', {
  value: new URL('https://m.youtube.com/watch?v=abcdefghijk'),
  configurable: true,
})
/* `bun test` runs every file in one process, and three other suites assert behaviour
 * *outside* a browser by finding no document. Borrow the page globals and give them
 * back, or this file quietly makes those three lie. */
const host = globalThis as Record<string, unknown>
const borrowed = new Map<string, { had: boolean; value?: unknown }>()
const hold = (key: string, value: unknown) => {
  if (!borrowed.has(key)) {
    borrowed.set(key, { had: key in host, value: host[key] })
  }
  host[key] = value
}

hold('window', window)
hold('document', document)
// The panel tests its click targets with `instanceof Element`, and linkedom only
// hands those classes out per element.
hold('Element', (document.documentElement as unknown as { constructor: unknown }).constructor)
// The module graph reaches `content/player.ts`, which listens on screen.orientation
// while it loads. Nothing here needs those to do anything.
hold('screen', { orientation: { addEventListener() {}, removeEventListener() {}, type: 'portrait-primary', angle: 0 } })
if (!('MutationObserver' in host)) {
  hold(
    'MutationObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
}

const { installFullscreenControls } = await import('./fullscreen-controls')

const video = document.querySelector('video')!
// linkedom has no HTMLVideoElement global, and the panel's `instanceof` guard wants
// one: hand it the constructor this element actually came from so the guard is true
// for the video and false for everything else.
hold('HTMLVideoElement', (video as unknown as { constructor: unknown }).constructor)
Object.defineProperty(video, 'currentTime', { value: 100, writable: true, configurable: true })
Object.defineProperty(video, 'duration', { value: 600, configurable: true })
Object.defineProperty(video, 'playbackRate', { value: 1, writable: true, configurable: true })
Object.defineProperty(video, 'paused', { value: false, configurable: true })

installFullscreenControls()

const EventCtor = (window as unknown as { Event: typeof Event }).Event

// The button is drawn on the fullscreen change, then clicked to open the panel.
function openPanel() {
  document.dispatchEvent(new EventCtor('fullscreenchange'))
  const button = document.getElementById('_nou_fs_btn') as HTMLButtonElement | null
  expect(button).not.toBeNull()
  button!.click()
  const panel = document.getElementById('_nou_fs_panel')
  expect(panel).not.toBeNull()
  return panel as HTMLElement
}

describe('the fullscreen panel rows', () => {
  beforeEach(() => {
    document.getElementById('_nou_fs_panel')?.remove()
    document.getElementById('_nou_desc_panel')?.remove()
    document.getElementById('_nou_desc_scrim')?.remove()
    delete (window as unknown as Record<string, unknown>).ytInitialPlayerResponse
  })

  /* The row used to close the panel first and then try to build the card, so a
   * video with nothing to read left the press with no card and no row either. */
  test('a description that cannot be read leaves the row in place, greyed', () => {
    const panel = openPanel()
    const desc = panel.querySelector<HTMLButtonElement>('#_nou_fs_desc')
    expect(desc).not.toBeNull()

    desc!.click()

    expect(document.getElementById('_nou_desc_panel')).toBeNull()
    expect(document.getElementById('_nou_fs_panel')).not.toBeNull()
    expect(desc!.disabled).toBe(true)
    expect(desc!.getAttribute('aria-disabled')).toBe('true')
  })

  test('a description that can be read opens the card and closes the panel', () => {
    ;(window as unknown as Record<string, unknown>).ytInitialPlayerResponse = {
      videoDetails: {
        title: 'A clip',
        author: 'Someone',
        viewCount: '1234',
        shortDescription: 'The whole description.',
      },
    }
    const panel = openPanel()

    panel.querySelector<HTMLButtonElement>('#_nou_fs_desc')!.click()

    const card = document.getElementById('_nou_desc_panel')
    expect(card).not.toBeNull()
    // The card has to live inside the fullscreen element, or it is never painted.
    expect(card!.parentElement).toBe(playerContainer)
    expect(card!.textContent).toContain('The whole description.')
    expect(document.getElementById('_nou_fs_panel')).toBeNull()
  })

  /* Captions come back null while the module is still loading; the press still has
   * to show something for itself. */
  test('a captions press asks again when the player had nothing to change', () => {
    const panel = openPanel()
    const captions = panel.querySelector<HTMLButtonElement>('#_nou_fs_captions')
    expect(captions).not.toBeNull()
    const before = captions!.getAttribute('aria-pressed')

    captions!.click()

    // Without a captions module on the page the answer stays null: the switch is
    // left exactly as it was rather than flipped on a guess.
    expect(captions!.getAttribute('aria-pressed')).toBe(before)
    expect(document.getElementById('_nou_fs_panel')).not.toBeNull()
  })
})

afterAll(() => {
  for (const [key, prior] of borrowed) {
    if (prior.had) {
      host[key] = prior.value
    } else {
      delete host[key]
    }
  }
})
