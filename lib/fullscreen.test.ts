import { describe, expect, it } from 'bun:test'
import { getFullscreenElement, getFullscreenVideo, isFullscreenNow, isFullscreenSession } from './fullscreen'

type FakeDoc = {
  fullscreenElement?: Element | null
  webkitFullscreenElement?: Element | null
  querySelector: (selector: string) => unknown
}

const fakeDoc = (options: { fullscreenElement?: Element | null; webkitFullscreenElement?: Element | null; video?: unknown }): Document =>
  ({
    fullscreenElement: options.fullscreenElement ?? null,
    webkitFullscreenElement: options.webkitFullscreenElement ?? null,
    querySelector: (selector: string) => (selector.includes('video') ? (options.video ?? null) : null),
  }) as unknown as Document

describe('fullscreen', () => {
  it('reads the standard element, then the webkit one', () => {
    const element = {} as Element
    expect(getFullscreenElement(fakeDoc({ fullscreenElement: element }))).toBe(element)
    expect(getFullscreenElement(fakeDoc({ webkitFullscreenElement: element }))).toBe(element)
    expect(getFullscreenElement(fakeDoc({}))).toBeNull()
  })

  it('takes the playing video when the element is not reported', () => {
    const video = { webkitDisplayingFullscreen: true }
    expect(getFullscreenVideo(fakeDoc({ video }))).toBe(video as never)
    expect(isFullscreenNow(fakeDoc({ video }))).toBe(true)
  })

  it('stays false when nothing is presenting fullscreen', () => {
    const video = { webkitDisplayingFullscreen: false }
    expect(isFullscreenNow(fakeDoc({ video }))).toBe(false)
    expect(isFullscreenNow(fakeDoc({}))).toBe(false)
  })

  it('lets the shell answer for the window between rotation and transition', () => {
    const doc = fakeDoc({ video: { webkitDisplayingFullscreen: false } })
    expect(isFullscreenNow(doc)).toBe(false)
    expect(isFullscreenSession(doc, { NouTubeFullscreenActive: true } as Window)).toBe(true)
    expect(isFullscreenSession(doc, { NouTubeFullscreenActive: false } as Window)).toBe(false)
    // Shells older than the flag never set it.
    expect(isFullscreenSession(doc, {} as Window)).toBe(false)
  })
})
