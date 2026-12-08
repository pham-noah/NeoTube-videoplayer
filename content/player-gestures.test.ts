import { beforeEach, describe, expect, test } from 'bun:test'
import { parseHTML } from 'linkedom'
import { SEEK_STEP_SECONDS } from '../lib/seek'
import { applyBrightness, gammaToLinear, resetBrightness } from './player-levels'
import { attachPlayerGestureListeners, isPlayerGesturesSupported } from './player-gestures'
import { resetSeekChain, seekTo } from './seek'

// The tap streak is module state because it outlives one player instance; each
// test starts from a playhead it set itself, so it has to start from no streak.
beforeEach(() => resetSeekChain())

function createTouchEvent(
  EventCtor: typeof Event,
  type: 'touchstart' | 'touchmove' | 'touchend' | 'touchcancel',
  target: Element,
  touches: { clientX: number; clientY: number }[],
  changedTouches = touches,
) {
  const event = new EventCtor(type, { bubbles: true, cancelable: true }) as unknown as TouchEvent
  Object.defineProperty(event, 'target', { value: target })
  Object.defineProperty(event, 'touches', { value: touches })
  Object.defineProperty(event, 'changedTouches', { value: changedTouches })
  return event
}

function setupDom(
  options: {
    url?: string
    fullscreen?: boolean
    hasFullscreenButton?: boolean
    extraHtml?: string
    innerHeight?: number
  } = {},
) {
  const {
    url = 'https://m.youtube.com/watch?v=abcdefghijk',
    fullscreen = false,
    hasFullscreenButton = true,
    extraHtml = '',
    innerHeight = 800,
  } = options

  const buttonHtml = hasFullscreenButton ? '<button class="fullscreen-icon">FS</button>' : ''
  const html = `
    <html>
      <body>
        <div id="player-container-id">
          <div id="player-control-container">${buttonHtml}</div>
          <div id="movie_player">
            <video></video>
            <div class="ytPlayerProgressBarHost"></div>
          </div>
          ${extraHtml}
        </div>
      </body>
    </html>
  `
  const { document, window } = parseHTML(html)
  const parsedUrl = new URL(url)
  Object.defineProperty(document, 'location', { value: parsedUrl, configurable: true })
  Object.defineProperty(window, 'innerHeight', { value: innerHeight, configurable: true })

  const playerContainer = document.getElementById('player-container-id')!
  let fsClicks = 0
  let requestFullscreenCalls = 0
  let exitFullscreenCalls = 0

  const fsButton = document.querySelector<HTMLButtonElement>('.fullscreen-icon')
  fsButton?.addEventListener('click', () => {
    fsClicks += 1
  })
  playerContainer.requestFullscreen = async () => {
    requestFullscreenCalls += 1
  }

  Object.defineProperty(document, 'fullscreenElement', {
    value: fullscreen ? playerContainer : null,
    configurable: true,
  })
  document.exitFullscreen = async () => {
    exitFullscreenCalls += 1
  }

  const detach = attachPlayerGestureListeners(document, window as unknown as Window)

  return {
    document,
    window: window as unknown as Window,
    playerContainer,
    getFsClicks: () => fsClicks,
    getRequestFullscreenCalls: () => requestFullscreenCalls,
    getExitFullscreenCalls: () => exitFullscreenCalls,
    detach,
  }
}

function swipe(document: Document, target: Element, from: { x: number; y: number }, to: { x: number; y: number }) {
  const EventCtor = (document.defaultView as unknown as { Event: typeof Event }).Event
  const start = createTouchEvent(EventCtor, 'touchstart', target, [{ clientX: from.x, clientY: from.y }])
  target.dispatchEvent(start)
  const move = createTouchEvent(EventCtor, 'touchmove', target, [{ clientX: to.x, clientY: to.y }])
  target.dispatchEvent(move)
  const end = createTouchEvent(EventCtor, 'touchend', target, [], [{ clientX: to.x, clientY: to.y }])
  target.dispatchEvent(end)
  return { start, move, end }
}

describe('player gestures', () => {
  test('swiping up on the watch player enters fullscreen and marks intent', () => {
    const { document, window, getFsClicks, detach } = setupDom()
    const video = document.querySelector('video')!

    const { move } = swipe(document, video, { x: 200, y: 200 }, { x: 205, y: 120 })

    expect(move.defaultPrevented).toBe(true)
    expect(getFsClicks()).toBe(1)
    expect(typeof window.NouTubeFsIntent).toBe('number')
    expect(window.NouTubeFsIntent).toBeGreaterThan(0)
    detach()
  })

  test('leaves the player button alone when the page has already gone fullscreen', () => {
    const { document, window, playerContainer, getFsClicks, detach } = setupDom()
    const video = document.querySelector('video')!

    // m.youtube reads the same swipe as "go fullscreen"; it gets there before the
    // touch ends, and a click of our own would toggle that straight back off.
    const EventCtor = (document.defaultView as unknown as { Event: typeof Event }).Event
    video.dispatchEvent(createTouchEvent(EventCtor, 'touchstart', video, [{ clientX: 200, clientY: 200 }]))
    video.dispatchEvent(createTouchEvent(EventCtor, 'touchmove', video, [{ clientX: 200, clientY: 120 }]))
    Object.defineProperty(document, 'fullscreenElement', { value: playerContainer, configurable: true })
    video.dispatchEvent(createTouchEvent(EventCtor, 'touchend', video, [], [{ clientX: 200, clientY: 120 }]))

    expect(getFsClicks()).toBe(0)
    // The shell still has to rotate, and the page never says it is in fullscreen.
    expect(window.NouTubeFsIntent).toBeGreaterThan(0)
    detach()
  })

  test('falls back to requestFullscreen when .fullscreen-icon is absent', () => {
    const { document, getRequestFullscreenCalls, detach } = setupDom({ hasFullscreenButton: false })
    const video = document.querySelector('video')!

    swipe(document, video, { x: 200, y: 200 }, { x: 200, y: 120 })

    expect(getRequestFullscreenCalls()).toBe(1)
    detach()
  })

  test('swiping down in fullscreen exits fullscreen', () => {
    const { document, getExitFullscreenCalls, detach } = setupDom({ fullscreen: true })
    const video = document.querySelector('video')!

    const { move } = swipe(document, video, { x: 200, y: 150 }, { x: 205, y: 240 })

    expect(move.defaultPrevented).toBe(true)
    expect(getExitFullscreenCalls()).toBe(1)
    detach()
  })

  test('does not trigger on opposite directions, short swipes, or horizontal swipes', () => {
    const normal = setupDom()
    const normalVideo = normal.document.querySelector('video')!
    swipe(normal.document, normalVideo, { x: 200, y: 120 }, { x: 200, y: 220 }) // swipe down in normal
    const shortUp = swipe(normal.document, normalVideo, { x: 200, y: 200 }, { x: 200, y: 170 }) // short swipe up
    expect(shortUp.move.defaultPrevented).toBe(true)
    swipe(normal.document, normalVideo, { x: 200, y: 200 }, { x: 300, y: 130 }) // mostly horizontal
    expect(normal.getFsClicks()).toBe(0)
    normal.detach()

    const fs = setupDom({ fullscreen: true })
    const fsVideo = fs.document.querySelector('video')!
    swipe(fs.document, fsVideo, { x: 200, y: 240 }, { x: 200, y: 140 }) // swipe up in fullscreen
    swipe(fs.document, fsVideo, { x: 200, y: 150 }, { x: 200, y: 180 }) // short swipe down
    expect(fs.getExitFullscreenCalls()).toBe(0)
    fs.detach()
  })

  test('ignores touches on progress bars, buttons, bottom sheets, and Shorts', () => {
    const { document, getFsClicks, detach } = setupDom({
      extraHtml:
        '<div class="ytChapteredProgressBarHost"><span class="chapter-fill"></span></div>' +
        '<ytm-bottom-sheet-renderer><div class="sheet-body"></div></ytm-bottom-sheet-renderer>',
    })

    swipe(document, document.querySelector('.ytPlayerProgressBarHost')!, { x: 200, y: 200 }, { x: 200, y: 120 })
    const chaptered = swipe(document, document.querySelector('.chapter-fill')!, { x: 200, y: 200 }, { x: 200, y: 120 })
    expect(chaptered.move.defaultPrevented).toBe(false)
    swipe(document, document.querySelector('.fullscreen-icon')!, { x: 200, y: 200 }, { x: 200, y: 120 })
    swipe(document, document.querySelector('.sheet-body')!, { x: 200, y: 200 }, { x: 200, y: 120 })
    expect(getFsClicks()).toBe(0)
    detach()

    const shorts = setupDom({ url: 'https://m.youtube.com/shorts/abcdefghijk' })
    swipe(shorts.document, shorts.document.querySelector('video')!, { x: 200, y: 200 }, { x: 200, y: 120 })
    expect(shorts.getFsClicks()).toBe(0)
    shorts.detach()

    const shortsFs = setupDom({ url: 'https://m.youtube.com/shorts/abcdefghijk', fullscreen: true })
    swipe(shortsFs.document, shortsFs.document.querySelector('video')!, { x: 200, y: 150 }, { x: 200, y: 240 })
    expect(shortsFs.getExitFullscreenCalls()).toBe(0)
    shortsFs.detach()
  })

  test('ignores gestures when locked, in mini player, on YouTube Music, or near screen edges', () => {
    const locked = setupDom({
      fullscreen: true,
      extraHtml: '<div id="_nou_lock_overlay"></div>',
    })
    const lockedSwipe = swipe(
      locked.document,
      locked.document.querySelector('video')!,
      { x: 200, y: 150 },
      { x: 200, y: 240 },
    )
    expect(lockedSwipe.move.defaultPrevented).toBe(false)
    expect(locked.getExitFullscreenCalls()).toBe(0)
    locked.detach()

    const mini = setupDom()
    mini.document.documentElement.classList.add('_nou_native_mini')
    swipe(mini.document, mini.document.querySelector('video')!, { x: 200, y: 200 }, { x: 200, y: 120 })
    expect(mini.getFsClicks()).toBe(0)
    mini.detach()

    const music = setupDom({ url: 'https://music.youtube.com/watch?v=abcdefghijk' })
    swipe(music.document, music.document.querySelector('video')!, { x: 200, y: 200 }, { x: 200, y: 120 })
    expect(music.getFsClicks()).toBe(0)
    music.detach()

    const edge = setupDom({ fullscreen: true, innerHeight: 800 })
    swipe(edge.document, edge.document.querySelector('video')!, { x: 200, y: 10 }, { x: 200, y: 120 })
    expect(edge.getExitFullscreenCalls()).toBe(0)
    edge.detach()
  })

  /* The music site was blocked outright, which left its fullscreen picture with
   * no gestures at all -- the one place on that site where there is nothing else
   * on screen to conflict with. */
  test('the music site keeps its gestures once the picture is fullscreen', () => {
    const music = setupDom({ url: 'https://music.youtube.com/watch?v=abcdefghijk', fullscreen: true })
    swipe(music.document, music.document.querySelector('video')!, { x: 200, y: 150 }, { x: 200, y: 260 })
    expect(music.getExitFullscreenCalls()).toBe(1)
    music.detach()

    // And the page itself is still the page's: the same swipe outside
    // fullscreen has to stay a scroll.
    const page = setupDom({ url: 'https://music.youtube.com/watch?v=abcdefghijk' })
    const scroll = swipe(page.document, page.document.querySelector('video')!, { x: 200, y: 200 }, { x: 200, y: 120 })
    expect(scroll.move.defaultPrevented).toBe(false)
    expect(page.getFsClicks()).toBe(0)
    page.detach()
  })

  test('cancels gesture on multi-touch', () => {
    const { document, getFsClicks, detach } = setupDom()
    const video = document.querySelector('video')!
    const EventCtor = (document.defaultView as unknown as { Event: typeof Event }).Event

    video.dispatchEvent(createTouchEvent(EventCtor, 'touchstart', video, [{ clientX: 200, clientY: 200 }]))
    video.dispatchEvent(
      createTouchEvent(EventCtor, 'touchstart', video, [
        { clientX: 200, clientY: 200 },
        { clientX: 240, clientY: 200 },
      ]),
    )
    video.dispatchEvent(createTouchEvent(EventCtor, 'touchend', video, [], [{ clientX: 200, clientY: 120 }]))

    expect(getFsClicks()).toBe(0)
    detach()
  })

  test('discards gesture if watch URL or player changes mid-swipe', () => {
    const { document, playerContainer, getFsClicks, getRequestFullscreenCalls, detach } = setupDom()
    const video = document.querySelector('video')!
    const EventCtor = (document.defaultView as unknown as { Event: typeof Event }).Event

    video.dispatchEvent(createTouchEvent(EventCtor, 'touchstart', video, [{ clientX: 200, clientY: 200 }]))
    Object.defineProperty(document, 'location', {
      value: new URL('https://m.youtube.com/watch?v=anothervideo'),
      configurable: true,
    })
    video.dispatchEvent(createTouchEvent(EventCtor, 'touchend', video, [], [{ clientX: 200, clientY: 120 }]))
    expect(getFsClicks()).toBe(0)
    expect(getRequestFullscreenCalls()).toBe(0)

    Object.defineProperty(document, 'location', {
      value: new URL('https://m.youtube.com/watch?v=abcdefghijk'),
      configurable: true,
    })
    const overlay = document.getElementById('player-control-container')!
    overlay.dispatchEvent(createTouchEvent(EventCtor, 'touchstart', overlay, [{ clientX: 200, clientY: 200 }]))
    document.getElementById('movie_player')!.remove()
    overlay.dispatchEvent(createTouchEvent(EventCtor, 'touchend', overlay, [], [{ clientX: 200, clientY: 120 }]))
    expect(getFsClicks()).toBe(0)
    expect(getRequestFullscreenCalls()).toBe(0)

    video.dispatchEvent(createTouchEvent(EventCtor, 'touchstart', video, [{ clientX: 200, clientY: 200 }]))
    playerContainer.remove()
    document.body.dispatchEvent(
      createTouchEvent(EventCtor, 'touchend', document.body, [], [{ clientX: 200, clientY: 120 }]),
    )
    expect(getFsClicks()).toBe(0)
    expect(getRequestFullscreenCalls()).toBe(0)
    detach()
  })

  test('catches fullscreen API rejections and clears NouTubeFsIntent', async () => {
    const { document, window, playerContainer, detach } = setupDom({ hasFullscreenButton: false })
    playerContainer.requestFullscreen = async () => {
      throw new Error('denied')
    }
    const video = document.querySelector('video')!
    swipe(document, video, { x: 200, y: 200 }, { x: 200, y: 120 })
    await Promise.resolve()
    expect(window.NouTubeFsIntent).toBe(0)
    detach()
  })

  test('clears NouTubeFsIntent when button click does not enter fullscreen', async () => {
    const { document, window, detach } = setupDom()
    document.querySelector('.fullscreen-icon')!.addEventListener(
      'click',
      () => {
        window.NouTubeFsIntent = (window.NouTubeFsIntent || 0) + 5
      },
      true,
    )
    const video = document.querySelector('video')!
    swipe(document, video, { x: 200, y: 200 }, { x: 200, y: 120 })
    expect(window.NouTubeFsIntent).toBeGreaterThan(0)
    await new Promise((resolve) => setTimeout(resolve, 550))
    expect(window.NouTubeFsIntent).toBe(0)
    detach()
  })

  test('checks iOS fullscreenEnabled before isAndroid', () => {
    expect(
      isPlayerGesturesSupported(
        { NouTubeIOS: true, isAndroid: true } as unknown as Window,
        { fullscreenEnabled: false } as Document,
      ),
    ).toBe(false)
    expect(
      isPlayerGesturesSupported(
        { NouTubeIOS: true, isAndroid: true } as unknown as Window,
        { fullscreenEnabled: true } as Document,
      ),
    ).toBe(true)
    expect(
      isPlayerGesturesSupported({ isAndroid: true } as unknown as Window, { fullscreenEnabled: false } as Document),
    ).toBe(true)
  })
})

/*
 * The three ways this was broken on a phone: the finger lands on an overlay
 * that sits beside the player rather than inside it, fullscreen is the video
 * element's own presentation with `document.fullscreenElement` still null, and
 * the swipe down arrives while YouTube is rebuilding the player.
 */
describe('player gestures on the fullscreen states a phone actually reports', () => {
  test('takes a swipe that starts on an overlay drawn over the player', () => {
    const { document, playerContainer, getFsClicks, detach } = setupDom({
      extraHtml: '<div id="player-shade"></div>',
    })
    playerContainer.getBoundingClientRect = () =>
      ({ left: 0, top: 0, right: 412, bottom: 232, width: 412, height: 232, x: 0, y: 0 }) as DOMRect
    const shade = document.getElementById('player-shade')!

    swipe(document, shade, { x: 200, y: 200 }, { x: 202, y: 120 })

    expect(getFsClicks()).toBe(1)
    detach()
  })

  test("swiping down exits the video element's own fullscreen", () => {
    const { document, detach } = setupDom({ hasFullscreenButton: false })
    const video = document.querySelector('video') as HTMLVideoElement & {
      webkitDisplayingFullscreen?: boolean
      webkitExitFullscreen?: () => void
    }
    let exits = 0
    video.webkitDisplayingFullscreen = true
    video.webkitExitFullscreen = () => {
      exits += 1
    }

    swipe(document, video, { x: 200, y: 150 }, { x: 203, y: 240 })

    expect(exits).toBe(1)
    expect(document.fullscreenElement).toBe(null)
    detach()
  })

  test("swiping up enters the video element's fullscreen when it is the only route", () => {
    const { document, detach } = setupDom({ hasFullscreenButton: false })
    const video = document.querySelector('video') as HTMLVideoElement & {
      webkitEnterFullscreen?: () => void
    }
    let enters = 0
    video.webkitEnterFullscreen = () => {
      enters += 1
    }

    swipe(document, video, { x: 200, y: 200 }, { x: 200, y: 120 })

    expect(enters).toBe(1)
    detach()
  })

  test('a swipe down still exits after the fullscreen element is replaced', () => {
    const { document, getExitFullscreenCalls, detach } = setupDom({ fullscreen: true })
    // Entering fullscreen makes YouTube wrap the player in a fresh element; the
    // gesture must follow the state, not the node it started on.
    Object.defineProperty(document, 'fullscreenElement', { value: document.body, configurable: true })

    swipe(document, document.querySelector('video')!, { x: 200, y: 150 }, { x: 200, y: 240 })

    expect(getExitFullscreenCalls()).toBe(1)
    detach()
  })
})

/*
 * Three gestures that used to be missing rather than broken: a horizontal drag
 * is a scrub, a vertical drag down either edge is brightness or volume, and a
 * run of double taps adds up from where the run started instead of compounding.
 */
describe('scrub, edge levels and stacked seeks', () => {
  const setPlayback = (video: Element, currentTime: number, duration: number) => {
    Object.defineProperty(video, 'currentTime', { value: currentTime, writable: true, configurable: true })
    Object.defineProperty(video, 'duration', { value: duration, writable: true, configurable: true })
    // The hold path reads the element's rate and refuses a non-finite one, so a
    // linkedom video with no rate at all would make every hold test pass by never
    // running. Give it the rate a playing video has.
    Object.defineProperty(video, 'playbackRate', { value: 1, writable: true, configurable: true })
    Object.defineProperty(video, 'paused', { value: false, writable: true, configurable: true })
  }

  const setWidth = (window: Window, width: number) => {
    Object.defineProperty(window, 'innerWidth', { value: width, configurable: true })
  }

  const tap = (document: Document, target: Element, x: number, y: number) => {
    const EventCtor = (document.defaultView as unknown as { Event: typeof Event }).Event
    target.dispatchEvent(createTouchEvent(EventCtor, 'touchstart', target, [{ clientX: x, clientY: y }]))
    const end = createTouchEvent(EventCtor, 'touchend', target, [], [{ clientX: x, clientY: y }])
    target.dispatchEvent(end)
    return end
  }

  /* The click a browser makes out of a lift: it starts on the video and bubbles.
   * linkedom has no capture pass, so this cannot be judged by which listener the
   * event reaches first -- the assertion is the cancellation the handler itself
   * records, which is the half that stops the page's own click work. */
  const clickOn = (document: Document, target: Element) => {
    const EventCtor = (document.defaultView as unknown as { Event: typeof Event }).Event
    const event = new EventCtor('click', { bubbles: true, cancelable: true })
    target.dispatchEvent(event)
    return event as Event
  }

  test('a horizontal drag scrubs, and says where it is aiming', () => {
    const { document, window, detach } = setupDom()
    setWidth(window, 400)
    const video = document.querySelector('video')!
    setPlayback(video, 60, 600)

    const { move } = swipe(document, video, { x: 50, y: 300 }, { x: 350, y: 302 })

    // preventDefault keeps the page from scrolling under the finger.
    expect(move.defaultPrevented).toBe(true)
    // Three quarters of the screen across, of the 120 s span.
    expect(video.currentTime).toBe(150)
    const badge = document.getElementById('_nou_player_badge')
    expect(badge?.textContent).toContain('+90 s')
    expect(badge?.textContent).toContain('2:30 / 10:00')
    detach()
  })

  test('a scrub that lands inside a chapter names it', () => {
    const { document, window, detach } = setupDom()
    setWidth(window, 400)
    const video = document.querySelector('video')!
    setPlayback(video, 60, 600)
    // Chapters are the author's own words, read out of the description the page
    // already carries -- the same list the fullscreen chips are built from.
    ;(window as unknown as { ytInitialPlayerResponse: unknown }).ytInitialPlayerResponse = {
      videoDetails: { shortDescription: '0:00 Intro\n2:00 The meadow', title: 'A walk', author: 'Someone' },
    }

    swipe(document, video, { x: 50, y: 300 }, { x: 350, y: 302 })

    const badge = document.getElementById('_nou_player_badge')
    expect(badge?.textContent).toContain('The meadow')
    expect(badge?.textContent).toContain('2:30 / 10:00')
    detach()
  })

  test('a vertical drag down the left edge dims instead of leaving fullscreen', () => {
    const { document, window, getExitFullscreenCalls, detach } = setupDom({ fullscreen: true })
    setWidth(window, 400)
    const writes: number[] = []
    window.NouTubeToken = 'token'
    window.NouTubeI = {
      setBrightness: (_token: string, value: number) => writes.push(value),
      getBrightness: () => 0.5,
    } as unknown as Window['NouTubeI']
    const video = document.querySelector('video')!

    swipe(document, video, { x: 20, y: 100 }, { x: 22, y: 300 })

    expect(getExitFullscreenCalls()).toBe(0)
    expect(writes.length).toBeGreaterThan(0)
    expect(writes[writes.length - 1]).toBeLessThan(0.1)
    expect(document.getElementById('_nou_player_badge')?.textContent).toContain('%')
    detach()
  })

  test('the right edge moves the media volume instead', () => {
    const { document, window, detach } = setupDom({ fullscreen: true })
    setWidth(window, 400)
    const indices: number[] = []
    window.NouTubeToken = 'token'
    window.NouTubeI = {
      getVolumeSteps: () => 15,
      getVolumeIndex: () => 4,
      setVolumeIndex: (_token: string, index: number) => indices.push(index),
    } as unknown as Window['NouTubeI']
    const video = document.querySelector('video')!

    swipe(document, video, { x: 380, y: 300 }, { x: 378, y: 120 })

    expect(indices.length).toBeGreaterThan(0)
    expect(indices[indices.length - 1]).toBeGreaterThan(4)
    detach()
  })

  /* The three pixels below are the drag people complain about: it used to wait
   * 14 px before engaging and then measure from the touch start, so the level
   * sat still and then snapped by that whole distance. */
  test('an edge drag engages at the tap threshold and does not jump the value', () => {
    const { document, window, detach } = setupDom({ fullscreen: true })
    setWidth(window, 400)
    const writes: number[] = []
    window.NouTubeToken = 'token'
    window.NouTubeI = {
      setBrightness: (_token: string, value: number) => writes.push(value),
      getBrightness: () => 0.5,
    } as unknown as Window['NouTubeI']
    const video = document.querySelector('video')!
    const EventCtor = (document.defaultView as unknown as { Event: typeof Event }).Event
    const moveTo = (y: number) =>
      video.dispatchEvent(createTouchEvent(EventCtor, 'touchmove', video, [{ clientX: 20, clientY: y }]))

    video.dispatchEvent(createTouchEvent(EventCtor, 'touchstart', video, [{ clientX: 20, clientY: 100 }]))
    moveTo(111)
    // 11 px is still within TAP_MAX_MOVE_PX: this could yet be a tap, so the
    // level must not have moved.
    expect(writes.length).toBe(0)
    moveTo(112)
    // Locked here, at the finger. Engaging is not a value change.
    expect(writes.length).toBe(0)
    moveTo(121)
    // 9 px of travel from the anchor, not 21 from the touch start.
    expect(writes.length).toBe(1)
    expect(writes[0]).toBeLessThan(gammaToLinear(0.87))
    expect(writes[0]).toBeGreaterThan(gammaToLinear(0.8))
    // The badge is up, and it is the live kind: the entrance animation ends at
    // opacity 0, so a drag badge without this class is invisible after 620 ms.
    const badge = document.getElementById('_nou_player_badge')!
    expect(badge.textContent).toContain('%')
    expect(badge.className).toContain('_nou_badge_live')
    detach()
  })

  /* The long press that is meant to be 2x speed also raises Chrome's own sheet and
   * the WebView's context menu, which lands over the picture instead of just the
   * video playing faster. */
  test('a long press on the player cannot raise the platform menu', () => {
    const { document, detach } = setupDom({ fullscreen: true })
    const video = document.querySelector('video')!
    const EventCtor = (document.defaultView as unknown as { Event: typeof Event }).Event

    const onVideo = new EventCtor('contextmenu', { bubbles: true, cancelable: true })
    video.dispatchEvent(onVideo)
    expect(onVideo.defaultPrevented).toBe(true)

    // The page keeps its own menus: only the player refuses them.
    const elsewhere = document.createElement('div')
    document.body.appendChild(elsewhere)
    const onPage = new EventCtor('contextmenu', { bubbles: true, cancelable: true })
    elsewhere.dispatchEvent(onPage)
    expect(onPage.defaultPrevented).toBe(false)
    detach()
  })

  test('a cancelled brightness drag keeps its value and takes its badge down', () => {
    const { document, window, detach } = setupDom({ fullscreen: true })
    setWidth(window, 400)
    const writes: number[] = []
    window.NouTubeToken = 'token'
    window.NouTubeI = {
      setBrightness: (_token: string, value: number) => writes.push(value),
      getBrightness: () => 0.5,
    } as unknown as Window['NouTubeI']
    const video = document.querySelector('video')!
    const EventCtor = (document.defaultView as unknown as { Event: typeof Event }).Event

    video.dispatchEvent(createTouchEvent(EventCtor, 'touchstart', video, [{ clientX: 20, clientY: 100 }]))
    video.dispatchEvent(createTouchEvent(EventCtor, 'touchmove', video, [{ clientX: 20, clientY: 140 }]))
    expect(document.getElementById('_nou_player_badge')).not.toBeNull()
    const before = writes.length

    // The platform takes the touch away: a system gesture, the app to the
    // background. Nothing is released, so this is the only place the value can be
    // written down -- and the only place the ms: 0 badge can be taken away, since
    // it has no timer of its own.
    video.dispatchEvent(createTouchEvent(EventCtor, 'touchcancel', video, []))
    expect(document.getElementById('_nou_player_badge')).toBeNull()
    expect(writes.length).toBe(before + 1)
    expect(writes[writes.length - 1]).toBe(writes[before - 1])
    detach()
  })

  /* The hold timer is disarmed by a move past HOLD_MAX_MOVE_PX (14), and an edge
   * level locks at LEVEL_START_PX (12): a drag that crept twelve pixels and then
   * slowed down was still armed, and 380 ms later it turned into 2x speed. */
  test('a slow edge drag never turns into a hold for speed', async () => {
    const { document, window, detach } = setupDom({ fullscreen: true })
    setWidth(window, 400)
    window.NouTubeToken = 'token'
    window.NouTubeI = {
      setBrightness: () => {},
      getBrightness: () => 0.5,
    } as unknown as Window['NouTubeI']
    const video = document.querySelector('video')!
    const EventCtor = (document.defaultView as unknown as { Event: typeof Event }).Event

    video.dispatchEvent(createTouchEvent(EventCtor, 'touchstart', video, [{ clientX: 20, clientY: 100 }]))
    video.dispatchEvent(createTouchEvent(EventCtor, 'touchmove', video, [{ clientX: 20, clientY: 113 }]))
    await new Promise((resolve) => setTimeout(resolve, 430))
    expect(video.playbackRate).not.toBe(2)
    detach()
  })

  test('a move that lands on the value already set is not applied again', () => {
    const { document, window, detach } = setupDom({ fullscreen: true })
    setWidth(window, 400)
    const indices: number[] = []
    window.NouTubeToken = 'token'
    window.NouTubeI = {
      getVolumeSteps: () => 15,
      getVolumeIndex: () => 4,
      setVolumeIndex: (_token: string, index: number) => indices.push(index),
    } as unknown as Window['NouTubeI']
    const video = document.querySelector('video')!
    const EventCtor = (document.defaultView as unknown as { Event: typeof Event }).Event
    const moveTo = (y: number) =>
      video.dispatchEvent(createTouchEvent(EventCtor, 'touchmove', video, [{ clientX: 380, clientY: y }]))

    video.dispatchEvent(createTouchEvent(EventCtor, 'touchstart', video, [{ clientX: 380, clientY: 300 }]))
    moveTo(288)
    // Under one step of travel: the index has not changed, so nothing is posted.
    moveTo(280)
    expect(indices).toEqual([])
    moveTo(268)
    moveTo(250)
    // Two steps for four moves: the native call runs once per step, not per event.
    expect(indices).toEqual([5, 6])
    detach()
  })

  /* At the top of the scale the value stops moving, and the badge used to be drawn
   * inside the "value changed" branch: the drag answered with nothing, which reads
   * as a gesture the player ignored -- and that is the exact shape of the earlier
   * "changing the volume gives no feedback" complaint. */
  test('a drag that has run out of range still answers with its badge', () => {
    const { document, window, detach } = setupDom({ fullscreen: true })
    setWidth(window, 400)
    const calls: number[] = []
    window.NouTubeToken = 'token'
    window.NouTubeI = {
      setBrightness: (_token: string, value: number) => {
        calls.push(value)
      },
      // Already at the top: this is where a drag has nothing left to change.
      getBrightness: () => 1,
      getVolumeSteps: () => 15,
      getVolumeIndex: () => 15,
      setVolumeIndex: () => {},
    } as unknown as Window['NouTubeI']
    const video = document.querySelector('video')!
    setPlayback(video, 60, 600)
    const EventCtor = (document.defaultView as unknown as { Event: typeof Event }).Event

    video.dispatchEvent(createTouchEvent(EventCtor, 'touchstart', video, [{ clientX: 30, clientY: 300 }]))
    video.dispatchEvent(createTouchEvent(EventCtor, 'touchmove', video, [{ clientX: 30, clientY: 200 }]))

    const badge = document.getElementById('_nou_player_badge')
    expect(badge).not.toBeNull()
    expect(badge!.textContent).toContain('100%')
    // Nothing to apply, so nothing is applied: only the badge moves.
    expect(calls).toEqual([])
    detach()
  })

  /* A scrub used to be drawn under YouTube's own control bar, which the page
   * raises on the first touch, and its buttons still took the tail of the drag.
   * The overlay is held down for the length of the gesture and handed back on the
   * release -- including a release nobody meant. */
  test('the page control layer is held down for the length of a drag, and handed back', () => {
    const { document, window, detach } = setupDom()
    setWidth(window, 400)
    const video = document.querySelector('video')!
    setPlayback(video, 60, 600)
    const html = document.documentElement
    const EventCtor = (document.defaultView as unknown as { Event: typeof Event }).Event

    expect(html.classList.contains('_nou_gesture_owns_finger')).toBe(false)
    video.dispatchEvent(createTouchEvent(EventCtor, 'touchstart', video, [{ clientX: 50, clientY: 300 }]))
    // The touch alone is not a drag yet: a tap belongs to the page.
    expect(html.classList.contains('_nou_gesture_owns_finger')).toBe(false)
    video.dispatchEvent(createTouchEvent(EventCtor, 'touchmove', video, [{ clientX: 200, clientY: 302 }]))
    expect(html.classList.contains('_nou_gesture_owns_finger')).toBe(true)
    video.dispatchEvent(createTouchEvent(EventCtor, 'touchend', video, [], [{ clientX: 200, clientY: 302 }]))
    expect(html.classList.contains('_nou_gesture_owns_finger')).toBe(false)
    detach()
  })

  test('a cancelled drag hands the page controls back too', () => {
    const { document, window, detach } = setupDom({ fullscreen: true })
    setWidth(window, 400)
    window.NouTubeToken = 'token'
    window.NouTubeI = {
      setBrightness: () => {},
      getBrightness: () => 0.5,
    } as unknown as Window['NouTubeI']
    const video = document.querySelector('video')!
    const EventCtor = (document.defaultView as unknown as { Event: typeof Event }).Event

    video.dispatchEvent(createTouchEvent(EventCtor, 'touchstart', video, [{ clientX: 20, clientY: 100 }]))
    video.dispatchEvent(createTouchEvent(EventCtor, 'touchmove', video, [{ clientX: 20, clientY: 160 }]))
    expect(document.documentElement.classList.contains('_nou_gesture_owns_finger')).toBe(true)
    // The platform takes the touch away: a system gesture, the app going back.
    video.dispatchEvent(createTouchEvent(EventCtor, 'touchcancel', video, []))
    expect(document.documentElement.classList.contains('_nou_gesture_owns_finger')).toBe(false)
    detach()
  })

  /* The hold is the page's own press-for-double-speed as well as ours: both timers
   * run on the same finger, and both put something on the video. Ours takes the
   * overlay down so only one of them is visible. */
  test('a hold hides the page controls as well as drawing its own pill', async () => {
    const { document, window, detach } = setupDom()
    setWidth(window, 400)
    const video = document.querySelector('video')!
    setPlayback(video, 60, 600)
    const EventCtor = (document.defaultView as unknown as { Event: typeof Event }).Event

    video.dispatchEvent(createTouchEvent(EventCtor, 'touchstart', video, [{ clientX: 200, clientY: 300 }]))
    await new Promise((resolve) => setTimeout(resolve, 430))
    expect(video.playbackRate).toBe(2)
    expect(document.documentElement.classList.contains('_nou_gesture_owns_finger')).toBe(true)
    video.dispatchEvent(createTouchEvent(EventCtor, 'touchend', video, [], [{ clientX: 200, clientY: 300 }]))
    expect(video.playbackRate).toBe(1)
    expect(document.documentElement.classList.contains('_nou_gesture_owns_finger')).toBe(false)
    detach()
  })

  /* The hold used to arm anywhere on the picture. In fullscreen the sides are
   * where a brightness or volume drag starts, and a finger that settled there
   * before it moved spent 380 ms and turned into 2x -- cancelling the drag it had
   * just begun. Only the middle of the player arms it now. */
  test('a hold at either side of the player does not speed the video up', async () => {
    const { document, window, detach } = setupDom({ fullscreen: true })
    setWidth(window, 400)
    const video = document.querySelector('video')!
    setPlayback(video, 60, 600)
    const EventCtor = (document.defaultView as unknown as { Event: typeof Event }).Event

    video.dispatchEvent(createTouchEvent(EventCtor, 'touchstart', video, [{ clientX: 20, clientY: 300 }]))
    await new Promise((resolve) => setTimeout(resolve, 430))
    expect(video.playbackRate).toBe(1)
    expect(document.getElementById('_nou_player_badge')).toBeNull()
    video.dispatchEvent(createTouchEvent(EventCtor, 'touchend', video, [], [{ clientX: 20, clientY: 300 }]))

    video.dispatchEvent(createTouchEvent(EventCtor, 'touchstart', video, [{ clientX: 380, clientY: 300 }]))
    await new Promise((resolve) => setTimeout(resolve, 430))
    expect(video.playbackRate).toBe(1)
    detach()
  })

  /* The top of the brightness scale handed the window back to Android (-1) instead
   * of asking for full: drag the brightness all the way up on a phone that sits at
   * 30% and the screen dims to 30% at the end of the drag. Handing back is its own
   * action. */
  test('the top of the brightness scale is full brightness, not a hand-back to Android', () => {
    const calls: number[] = []
    const win = {
      NouTubeToken: 'token',
      NouTubeI: {
        setBrightness: (_token: string, value: number) => {
          calls.push(value)
        },
      },
    } as unknown as Window

    applyBrightness(100, win)
    applyBrightness(0, win)
    resetBrightness(win)

    expect(calls[0]).toBe(1)
    expect(calls[1]).toBe(0)
    // Only the reset says "the window is yours again".
    expect(calls[2]).toBe(-1)
  })

  test('repeated double taps add up from where the run started', () => {
    const { document, detach } = setupDom()
    const video = document.querySelector('video')!
    setPlayback(video, 100, 600)

    tap(document, video, 300, 200)
    tap(document, video, 300, 200)
    expect(video.currentTime).toBe(100 + SEEK_STEP_SECONDS)

    // Every tap after the first adds one step to the run: a third tap lands two
    // steps in, measured from 100, not one step on from the 110 the last jump
    // left behind.
    tap(document, video, 300, 200)
    expect(video.currentTime).toBe(100 + SEEK_STEP_SECONDS * 2)
    detach()
  })

  test('swallows the click YouTube would answer with its own skip', () => {
    const { document, detach } = setupDom()
    const video = document.querySelector('video')!
    setPlayback(video, 100, 600)
    tap(document, video, 300, 200)
    tap(document, video, 300, 200)

    const EventCtor = (document.defaultView as unknown as { Event: typeof Event }).Event
    const click = new EventCtor('click', { bubbles: true, cancelable: true })
    video.dispatchEvent(click)

    expect(click.defaultPrevented).toBe(true)
    detach()
  })

  test('the next finger down gets its click back after a double tap', () => {
    const { document, detach } = setupDom()
    const video = document.querySelector('video')!
    setPlayback(video, 100, 600)
    tap(document, video, 300, 200)
    tap(document, video, 300, 200)

    const EventCtor = (document.defaultView as unknown as { Event: typeof Event }).Event
    // The page never delivers the double tap's own click in some WebViews, so the
    // window used to stay armed and eat the honest pause tap that follows. Putting
    // a finger back down is proof the earlier click is done with.
    video.dispatchEvent(createTouchEvent(EventCtor, 'touchstart', video, [{ clientX: 300, clientY: 200 }]))
    const click = new EventCtor('click', { bubbles: true, cancelable: true })
    video.dispatchEvent(click)

    expect(click.defaultPrevented).toBe(false)
    detach()
  })

  test('a jump from a scrub or a chapter ends the tap run', () => {
    const { document, detach } = setupDom()
    const video = document.querySelector('video')!
    setPlayback(video, 100, 600)
    tap(document, video, 300, 200)
    tap(document, video, 300, 200)
    expect(video.currentTime).toBe(100 + SEEK_STEP_SECONDS)

    // The playhead is somewhere the streak never visited, so the next tap has to
    // count from there: +10 from 300, not the third step of a run that started at 100.
    expect(seekTo(document, 300)).toBe(true)
    tap(document, video, 300, 200)
    expect(video.currentTime).toBe(300 + SEEK_STEP_SECONDS)
    detach()
  })

  test('a drag moves one badge instead of rebuilding it on every frame', () => {
    const { document, window, detach } = setupDom()
    setWidth(window, 400)
    const video = document.querySelector('video')!
    setPlayback(video, 100, 600)
    const EventCtor = (document.defaultView as unknown as { Event: typeof Event }).Event
    const touch = (type: 'touchstart' | 'touchmove', x: number) =>
      video.dispatchEvent(createTouchEvent(EventCtor, type, video, [{ clientX: x, clientY: 300 }]))

    touch('touchstart', 150)
    touch('touchmove', 200)
    const first = document.getElementById('_nou_player_badge')
    touch('touchmove', 240)
    const second = document.getElementById('_nou_player_badge')

    expect(first).not.toBeNull()
    expect(second).toBe(first)
    expect(document.querySelectorAll('#_nou_player_badge').length).toBe(1)
    detach()
  })

  test('a switched-off gesture leaves the drag to the page', () => {
    const { document, window, detach } = setupDom()
    setWidth(window, 400)
    const video = document.querySelector('video')!
    setPlayback(video, 100, 600)
    ;(window as any).NouTube = { getSettings: () => ({ playerGestures: false }) }

    swipe(document, video, { x: 150, y: 300 }, { x: 240, y: 305 })

    expect(video.currentTime).toBe(100)
    expect(document.getElementById('_nou_player_badge')).toBeNull()
    detach()
  })

  test('double tap can be switched off while the scrub still works', () => {
    const { document, window, detach } = setupDom()
    setWidth(window, 400)
    const video = document.querySelector('video')!
    setPlayback(video, 100, 600)
    ;(window as any).NouTube = { getSettings: () => ({ gestureDoubleTapSeek: false }) }

    tap(document, video, 300, 200)
    tap(document, video, 302, 201)
    expect(video.currentTime).toBe(100)

    swipe(document, video, { x: 150, y: 300 }, { x: 240, y: 305 })
    expect(video.currentTime).toBeGreaterThan(100)
    detach()
  })

  /* The control is inside the test: the same flick, on the same document, one step
   * before and after the switch, so a swipe that was never recognised cannot make
   * this pass. */
  test('the swipe up to fullscreen has its own switch', () => {
    const { document, window, getFsClicks, detach } = setupDom()
    const video = document.querySelector('video')!
    ;(window as unknown as { NouTube?: unknown }).NouTube = {
      getSettings: () => ({ gestureFullscreenSwipe: false }),
    }
    const clicksBefore = getFsClicks()
    const intentBefore = window.NouTubeFsIntent

    swipe(document, video, { x: 200, y: 200 }, { x: 205, y: 120 })

    // Nothing moved: no button click, no fullscreen intent.
    expect(getFsClicks()).toBe(clicksBefore)
    expect(window.NouTubeFsIntent).toBe(intentBefore)

    delete (window as { NouTube?: unknown }).NouTube
    swipe(document, video, { x: 200, y: 200 }, { x: 205, y: 120 })

    expect(getFsClicks()).toBe(clicksBefore + 1)
    expect(window.NouTubeFsIntent).toBeTruthy()
    detach()
  })

  /* The page's own press-for-double-speed arms on touchstart and lets go on the
   * release it is waiting for. A skipped release leaves it at 2x -- which is what a
   * burst of skip taps turned into. So the second tap never reaches the player. */
  test('the second tap of a double tap never reaches the player', () => {
    const { document, window, detach } = setupDom()
    setWidth(window, 400)
    const video = document.querySelector('video')!
    setPlayback(video, 100, 600)
    const seen: string[] = []
    for (const type of ['touchstart', 'touchmove', 'touchend'] as const) {
      document.addEventListener(type, () => seen.push(type))
    }

    tap(document, video, 300, 200)
    const afterFirstTap = seen.slice()
    const EventCtor = (document.defaultView as unknown as { Event: typeof Event }).Event
    const secondStart = createTouchEvent(EventCtor, 'touchstart', video, [{ clientX: 302, clientY: 201 }])
    video.dispatchEvent(secondStart)

    // The first tap is the page's business: it saw both halves of it.
    expect(afterFirstTap).toEqual(['touchstart', 'touchend'])
    // The second one is not, and it is cancelled before it can become a click.
    expect(seen).toEqual(['touchstart', 'touchend'])
    expect(secondStart.defaultPrevented).toBe(true)
    detach()
  })

  /* A brightness drag ends with the finger leaving the glass, and the browser
   * turns that lift into a click on the video -- which the player reads as
   * play/pause. The drag takes the click it caused and nothing else. */
  test('the click a brightness drag leaves behind does not reach the player', () => {
    const { document, window, detach } = setupDom({ fullscreen: true })
    setWidth(window, 400)
    const video = document.querySelector('video')!
    setPlayback(video, 100, 600)
    ;(window as unknown as { NouTubeI?: unknown }).NouTubeI = {
      getBrightness: () => 0.5,
      setBrightness: () => {},
    }

    // Left fifth of a fullscreen page, straight up: brightness, not a scrub.
    swipe(document, video, { x: 10, y: 400 }, { x: 12, y: 260 })
    expect(document.getElementById('_nou_player_badge')?.textContent).toContain('☀')

    expect(clickOn(document, video).defaultPrevented).toBe(true)
    detach()
  })

  /* The window belongs to the gesture that caused the click, not to the taps that
   * follow it: a plain tap has to reach the player or play/pause stops working. */
  test('a plain tap still delivers its click to the player', () => {
    const { document, window, detach } = setupDom()
    setWidth(window, 400)
    const video = document.querySelector('video')!
    setPlayback(video, 100, 600)

    tap(document, video, 300, 200)

    expect(clickOn(document, video).defaultPrevented).toBe(false)
    detach()
  })

  test('a drag keeps going, and still lands, when the page flips fullscreen mid-drag', () => {
    const { document, window, detach } = setupDom({ fullscreen: true })
    setWidth(window, 400)
    const video = document.querySelector('video')!
    setPlayback(video, 100, 600)
    const EventCtor = (document.defaultView as unknown as { Event: typeof Event }).Event
    const touch = (type: 'touchstart' | 'touchmove' | 'touchend', x: number) =>
      video.dispatchEvent(
        createTouchEvent(EventCtor, type, video, type === 'touchend' ? [] : [{ clientX: x, clientY: 302 }], [
          { clientX: x, clientY: 302 },
        ]),
      )

    touch('touchstart', 150)
    touch('touchmove', 210)
    // YouTube replaces the element it wraps the player in; that flipped this check
    // and dropped the drag halfway across.
    Object.defineProperty(document, 'fullscreenElement', { value: null, configurable: true })
    touch('touchmove', 250)
    touch('touchend', 250)

    expect(video.currentTime).toBeGreaterThan(100)
    detach()
  })

  test('the moves of a scrub stay out of the page', () => {
    const { document, window, detach } = setupDom()
    setWidth(window, 400)
    const video = document.querySelector('video')!
    setPlayback(video, 100, 600)
    const seen: string[] = []
    document.addEventListener('touchmove', () => seen.push('touchmove'))

    swipe(document, video, { x: 150, y: 300 }, { x: 240, y: 302 })

    // The page never learns the finger moved: no scrolling, no dragging the sheet.
    expect(seen).toEqual([])
    expect(video.currentTime).toBeGreaterThan(100)
    detach()
  })

  /* One finger reaches the page twice, as a touch and as a pointer, and YouTube's
   * gesture layer is built on the pointer events. Blocking the touch alone left the
   * swipe down free to open the desktop site. */
  test('a move the player takes is taken from the page as a pointer too', () => {
    const { document, window, detach } = setupDom()
    setWidth(window, 400)
    const video = document.querySelector('video')!
    setPlayback(video, 100, 600)
    const EventCtor = (document.defaultView as unknown as { Event: typeof Event }).Event
    const pointer = (type: string, x: number, y: number) => {
      const event = new EventCtor(type, { bubbles: true, cancelable: true }) as Event & Record<string, unknown>
      Object.assign(event, { pointerType: 'touch', isPrimary: true, clientX: x, clientY: y })
      return event
    }
    const seen: string[] = []
    document.addEventListener('pointermove', () => seen.push('pointermove'))
    document.addEventListener('pointerdown', () => seen.push('pointerdown'))

    video.dispatchEvent(createTouchEvent(EventCtor, 'touchstart', video, [{ clientX: 200, clientY: 200 }]))
    video.dispatchEvent(pointer('pointermove', 200, 140))
    video.dispatchEvent(pointer('pointermove', 200, 120))

    // A swipe down out of the player is ours; the page is told nothing about it.
    expect(seen).toEqual([])

    // And the second tap of a double tap does not even reach it as a pointer.
    tap(document, video, 300, 200)
    video.dispatchEvent(pointer('pointerdown', 301, 201))
    expect(seen).toEqual([])
    detach()
  })

  test('a second tap that misses the player is left to the page', () => {
    const { document, window, playerContainer, detach } = setupDom()
    // Beside the player, not inside it: a comment, the metadata line under the video.
    const below = document.createElement('div')
    below.textContent = 'comments'
    playerContainer.after(below)
    setWidth(window, 400)
    const video = document.querySelector('video')!
    setPlayback(video, 100, 600)
    const EventCtor = (document.defaultView as unknown as { Event: typeof Event }).Event
    const pointer = (x: number, y: number) => {
      const event = new EventCtor('pointerdown', { bubbles: true, cancelable: true }) as Event & Record<string, unknown>
      Object.assign(event, { pointerType: 'touch', isPrimary: true, clientX: x, clientY: y })
      return event
    }
    const seen: string[] = []
    document.addEventListener('pointerdown', () => seen.push('pointerdown'))

    tap(document, video, 300, 200)
    // Close enough in time and space to pair, but the finger is on the page.
    below.dispatchEvent(pointer(302, 205))

    expect(seen.length).toBe(1)
    detach()
  })

  test('a downward drag on the watch page stays with the page', () => {
    const { document, window, detach } = setupDom()
    setWidth(window, 400)
    const video = document.querySelector('video')!
    setPlayback(video, 100, 600)
    const EventCtor = (document.defaultView as unknown as { Event: typeof Event }).Event
    const pointer = (type: string, x: number, y: number) => {
      const event = new EventCtor(type, { bubbles: true, cancelable: true }) as Event & Record<string, unknown>
      Object.assign(event, { pointerType: 'touch', isPrimary: true, clientX: x, clientY: y })
      return event
    }
    const seen: string[] = []
    document.addEventListener('pointermove', () => seen.push('pointermove'))

    video.dispatchEvent(createTouchEvent(EventCtor, 'touchstart', video, [{ clientX: 200, clientY: 200 }]))
    // Down while not fullscreen is the page's own scroll towards the comments,
    // not one of the two swipes this player acts on.
    video.dispatchEvent(pointer('pointermove', 200, 260))

    expect(seen).toEqual(['pointermove'])
    detach()
  })

  test('a drag that outlives its element still lands on the replacement', () => {
    const { document, window, detach } = setupDom()
    setWidth(window, 400)
    const video = document.querySelector('video')!
    setPlayback(video, 100, 600)
    const EventCtor = (document.defaultView as unknown as { Event: typeof Event }).Event

    video.dispatchEvent(createTouchEvent(EventCtor, 'touchstart', video, [{ clientX: 150, clientY: 302 }]))
    video.dispatchEvent(createTouchEvent(EventCtor, 'touchmove', video, [{ clientX: 210, clientY: 302 }]))

    // YouTube re-wraps the player mid-drag: the element the drag started on leaves
    // the document, and the clip continues in a new one.
    const replacement = document.createElement('video')
    setPlayback(replacement, 100, 600)
    video.replaceWith(replacement)

    replacement.dispatchEvent(createTouchEvent(EventCtor, 'touchmove', replacement, [{ clientX: 250, clientY: 302 }]))
    replacement.dispatchEvent(
      createTouchEvent(EventCtor, 'touchend', replacement, [], [{ clientX: 250, clientY: 302 }]),
    )

    expect(replacement.currentTime).toBeGreaterThan(100)
    detach()
  })
})
