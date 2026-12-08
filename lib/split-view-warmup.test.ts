import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'bun:test'

const globalNames = ['window', 'document', 'location', 'history', 'MutationObserver'] as const
const originalGlobals = new Map(globalNames.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]))

function restoreGlobals() {
  for (const name of globalNames) {
    const descriptor = originalGlobals.get(name)
    if (descriptor) Object.defineProperty(globalThis, name, descriptor)
    else Reflect.deleteProperty(globalThis, name)
  }
}

function browser(url: string, hasRoot = true) {
  const location = new URL(url)
  const media = { muted: false }
  const messages: { type: string; data?: { url: string } }[] = []
  // Every listener the content script puts on the document, so a test can
  // deliver the event a real player would fire.
  const listeners = new Map<string, Set<(event: { target: unknown }) => void>>()
  let backCalls = 0
  let observerConnected = false
  const window = Object.assign(new EventTarget(), {
    NouTubeRole: 'player',
    NouTubePlayerWarmup: true,
    screen: { width: 393, height: 808 },
    NouTubeI: { onMessage: (payload: string) => messages.push(JSON.parse(payload)) },
  })
  const document = Object.assign(new EventTarget(), {
    location,
    documentElement: hasRoot ? {} : null,
    querySelectorAll: () => [media],
    addEventListener(type: string, listener: (event: { target: unknown }) => void) {
      const set = listeners.get(type) ?? new Set()
      set.add(listener)
      listeners.set(type, set)
      // Forwarded so dispatchEvent() on this fake still works for the tests that
      // drive 'DOMContentLoaded' the ordinary way.
      EventTarget.prototype.addEventListener.call(this, type, listener as EventListener)
    },
    removeEventListener(type: string, listener: (event: { target: unknown }) => void) {
      listeners.get(type)?.delete(listener)
      EventTarget.prototype.removeEventListener.call(this, type, listener as EventListener)
    },
  })
  const navigate = (_data: unknown, _unused: string, url?: string | URL | null) => {
    if (url) location.href = new URL(url, location.href).href
  }
  const history = {
    pushState: navigate,
    replaceState: navigate,
    back: () => {
      backCalls++
    },
  }
  class MutationObserver {
    observe() {
      observerConnected = true
    }
    disconnect() {
      observerConnected = false
    }
  }
  Object.assign(globalThis, { window, document, location, history, MutationObserver })
  return {
    window,
    document,
    location,
    history,
    media,
    messages,
    // Deliver an event the way the document would see one dispatched at `target`.
    emit(type: string, target: unknown) {
      for (const listener of listeners.get(type) ?? []) listener({ target })
    },
    get listenerTypes() {
      return Array.from(listeners.keys())
    },
    get backCalls() {
      return backCalls
    },
    get observerConnected() {
      return observerConnected
    },
  }
}

let content: typeof import('../content/split-view')

beforeAll(async () => {
  // content/utils reads the browser globals at import time.
  browser('https://m.youtube.com/')
  try {
    content = await import('../content/split-view')
  } finally {
    restoreGlobals()
  }
})

describe('player document warmup', () => {
  beforeEach(() => browser('https://m.youtube.com/'))
  afterEach(() => {
    content.setMuted(false)
    restoreGlobals()
  })

  const settleNavigation = () => new Promise((resolve) => setTimeout(resolve, 450))

  it('plays a fresh watch document despite a stale warmup prop', async () => {
    const page = browser('https://m.youtube.com/watch?v=first')
    content.installSplitView()

    expect(page.window.NouTubePlayerWarmup).toBe(false)
    expect(page.media.muted).toBe(false)
    expect(page.observerConnected).toBe(false)

    page.history.pushState(null, '', '/@channel')
    await settleNavigation()
    expect(page.messages).toEqual([{ type: 'open-page', data: { url: 'https://m.youtube.com/@channel' } }])
    expect(page.backCalls).toBe(1)
  })

  it('keeps the preloaded home muted without handing it to browsing', async () => {
    const page = browser('https://m.youtube.com/')
    content.installSplitView()
    page.window.dispatchEvent(new Event('yt-navigate-finish'))
    await settleNavigation()

    expect(page.media.muted).toBe(true)
    // A player that starts after the warmup is silenced from its own event;
    // there is no observer over the document any more (see setMuted).
    expect(page.listenerTypes).toContain('play')
    page.media.muted = false
    page.emit('volumechange', page.media)
    expect(page.media.muted).toBe(true)
    expect(page.messages).toEqual([])
    expect(page.backCalls).toBe(0)
  })

  it('checks the actual URL when the document root arrives later', () => {
    const page = browser('https://m.youtube.com/', false)
    content.installSplitView()
    page.location.href = 'https://m.youtube.com/watch?v=early'
    page.document.documentElement = {}
    page.document.dispatchEvent(new Event('DOMContentLoaded'))

    expect(page.window.NouTubePlayerWarmup).toBe(false)
    expect(page.media.muted).toBe(false)
    expect(page.observerConnected).toBe(false)
  })

  it('ends warmup permanently after the page reaches watch itself', async () => {
    const page = browser('https://m.youtube.com/')
    content.installSplitView()
    page.history.pushState(null, '', '/watch?v=first')
    await settleNavigation()

    expect(page.window.NouTubePlayerWarmup).toBe(false)
    expect(page.media.muted).toBe(false)
    expect(page.observerConnected).toBe(false)

    page.history.pushState(null, '', '/')
    await settleNavigation()
    expect(page.messages).toEqual([{ type: 'open-page', data: { url: 'https://m.youtube.com/' } }])
  })
})

describe('navigateWatch', () => {
  afterEach(() => {
    content.setMuted(false)
    restoreGlobals()
  })

  // The router only takes same-origin links; a www link is a cold load.
  it('opens a watch link from another YouTube host on the page host', () => {
    const page = browser('https://m.youtube.com/')
    const clicked: string[] = []
    Object.assign(page.document, {
      createElement: () => ({
        style: {},
        href: '',
        click() {
          clicked.push(this.href)
        },
        remove() {},
      }),
      body: { appendChild() {} },
    })

    expect(content.navigateWatch('https://www.youtube.com/watch?v=abc123&t=42s')).toBe(true)
    expect(clicked).toEqual(['https://m.youtube.com/watch?v=abc123&t=42s'])
  })
})
