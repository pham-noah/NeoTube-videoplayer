import { describe, expect, test } from 'bun:test'

/*
 * The module under test takes its document and window as arguments, so the test
 * builds two small fakes rather than a DOM: what matters is which clicks are
 * cancelled and where the page is sent, not how a browser renders an anchor.
 */

type Handler = [string, (event: any) => void, boolean | undefined]

const makeWindow = ({ href, hidden }: { href: string; hidden: boolean | undefined }) => {
  const handlers: Handler[] = []
  const assigned: string[] = []
  const replaced: string[] = []
  const win = {
    location: {
      href,
      hostname: new URL(href).hostname,
      assign: (url: string) => assigned.push(url),
      replace: (url: string) => replaced.push(url),
    },
    NouTube: { getSettings: () => ({ hideYTMusic: hidden }) },
    addEventListener: (type: string, fn: (event: any) => void, capture?: boolean) => handlers.push([type, fn, capture]),
  }
  return { win, handlers, assigned, replaced }
}

const makeDoc = () => {
  const handlers: Handler[] = []
  const doc = {
    addEventListener: (type: string, fn: (event: any) => void, capture?: boolean) => handlers.push([type, fn, capture]),
  }
  return { doc, handlers }
}

const clickOn = (href: string) => {
  const anchor = { href, closest: (selector: string) => (selector === 'a[href]' ? anchor : null) }
  let prevented = false
  let stopped = false
  return {
    event: {
      target: anchor,
      preventDefault: () => (prevented = true),
      stopPropagation: () => (stopped = true),
    },
    wasPrevented: () => prevented,
    wasStopped: () => stopped,
  }
}

describe('installNoYTMusic', () => {
  const load = async () => (await import('./no-yt-music')).installNoYTMusic as (doc: any, win: any) => void

  test('sends the page itself over when the music site is off', async () => {
    const install = await load()
    const { win, replaced } = makeWindow({ href: 'https://music.youtube.com/watch?v=abc', hidden: true })
    const { doc } = makeDoc()
    install(doc, win)
    expect(replaced).toEqual(['https://m.youtube.com/watch?v=abc'])
  })

  test('leaves a music page alone while the site is still on', async () => {
    const install = await load()
    const { win, replaced } = makeWindow({ href: 'https://music.youtube.com/watch?v=abc', hidden: false })
    const { doc } = makeDoc()
    install(doc, win)
    expect(replaced).toEqual([])
  })

  test('rewrites a music link clicked inside a page, in the capture phase', async () => {
    const install = await load()
    const { win, assigned } = makeWindow({ href: 'https://m.youtube.com/watch?v=zzz', hidden: true })
    const { doc, handlers } = makeDoc()
    install(doc, win)
    const click = handlers.find(([type]) => type === 'click')!
    expect(click[2]).toBe(true)
    const { event, wasPrevented, wasStopped } = clickOn('https://music.youtube.com/watch?v=abc')
    click[1](event)
    expect(wasPrevented()).toBe(true)
    // YouTube's own delegate would route the click through its SPA otherwise.
    expect(wasStopped()).toBe(true)
    expect(assigned).toEqual(['https://m.youtube.com/watch?v=abc'])
  })

  test('a music link is left to the page while the site is on', async () => {
    const install = await load()
    const { win, assigned } = makeWindow({ href: 'https://m.youtube.com/watch?v=zzz', hidden: false })
    const { doc, handlers } = makeDoc()
    install(doc, win)
    const click = handlers.find(([type]) => type === 'click')!
    const { event, wasPrevented } = clickOn('https://music.youtube.com/watch?v=abc')
    click[1](event)
    expect(wasPrevented()).toBe(false)
    expect(assigned).toEqual([])
  })

  test('an ordinary link is never touched', async () => {
    const install = await load()
    const { win, assigned } = makeWindow({ href: 'https://m.youtube.com/watch?v=zzz', hidden: true })
    const { doc, handlers } = makeDoc()
    install(doc, win)
    const click = handlers.find(([type]) => type === 'click')!
    const { event, wasPrevented } = clickOn('https://m.youtube.com/watch?v=abc')
    click[1](event)
    expect(wasPrevented()).toBe(false)
    expect(assigned).toEqual([])
  })

  test('a settings push that arrives late still sends a music page over', async () => {
    const install = await load()
    // Nothing is known about the switch when the document starts.
    const { win, handlers, replaced } = makeWindow({ href: 'https://music.youtube.com/', hidden: undefined })
    const { doc } = makeDoc()
    install(doc, win)
    expect(replaced).toEqual(['https://m.youtube.com/'])
    const push = handlers.find(([type]) => type === 'noutube:settings')!
    // Someone turned the switch on while the music page was open.
    ;(win as any).NouTube.getSettings = () => ({ hideYTMusic: true })
    push[1]({})
    expect(replaced).toEqual(['https://m.youtube.com/', 'https://m.youtube.com/'])
  })
})
