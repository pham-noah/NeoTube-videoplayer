import { beforeEach, describe, expect, test } from 'bun:test'
import {
  browseSwap$,
  canSwapTo,
  consumeSwap,
  homeOfUrl,
  homeUrl,
  needsLoad,
  noteLoad,
  otherHome,
  otherSlot,
  takeWarm,
  warmInactive,
} from './browse-swap'

const MUSIC = 'https://music.youtube.com'
const VIDEO = 'https://m.youtube.com'

const reset = () => {
  browseSwap$.set({
    active: 'a',
    a: null,
    b: null,
    aReady: false,
    bReady: false,
    aAtHome: false,
    bAtHome: false,
    warm: null,
    swapped: false,
    swapUrl: null,
  })
}

describe('browse-swap', () => {
  beforeEach(reset)

  test('reads the home out of a url, and nothing out of a non-home one', () => {
    expect(homeOfUrl('https://m.youtube.com/')).toBe('yt')
    expect(homeOfUrl('https://music.youtube.com/')).toBe('yt-music')
    expect(homeOfUrl('https://music.youtube.com/watch?v=x')).toBe('yt-music')
  })

  test('the other home is the one not on screen', () => {
    expect(otherHome('yt')).toBe('yt-music')
    expect(otherSlot('a')).toBe('b')
    expect(homeUrl('yt-music')).toBe('https://music.youtube.com/')
  })

  test('a switch with nothing warmed has to navigate', () => {
    noteLoad('a', 'https://m.youtube.com/')
    expect(canSwapTo('yt-music')).toBe(false)
    expect(takeWarm('yt-music', MUSIC)).toBe(false)
    expect(browseSwap$.active.get()).toBe('a')
  })

  test('a warmed slot flips, and the slot left behind stays warm for the way back', () => {
    noteLoad('a', 'https://m.youtube.com/')
    warmInactive('yt-music')
    noteLoad('b', 'https://music.youtube.com/')

    expect(takeWarm('yt-music', MUSIC)).toBe(true)
    expect(browseSwap$.active.get()).toBe('b')
    // Coming back is a flip too: the page we left is still loaded.
    expect(takeWarm('yt', VIDEO)).toBe(true)
    expect(browseSwap$.active.get()).toBe('a')
  })

  test('the flip is announced once, for the url observer', () => {
    noteLoad('a', 'https://m.youtube.com/')
    warmInactive('yt-music')
    noteLoad('b', 'https://music.youtube.com/')
    takeWarm('yt-music', MUSIC)

    expect(consumeSwap(MUSIC)).toBe(true)
    expect(consumeSwap(MUSIC)).toBe(false)
  })

  test('a url change the flip did not make is never swallowed by it', () => {
    // The latch outlives the emit when the address the switch wrote is the
    // address the page already had -- nothing changes, so nothing fires. The
    // observer still owns every later url, and a navigation it drops is a page
    // that never loads.
    noteLoad('a', 'https://m.youtube.com/')
    warmInactive('yt-music')
    noteLoad('b', 'https://music.youtube.com/')
    takeWarm('yt-music', MUSIC)

    expect(consumeSwap('https://music.youtube.com/watch?v=abc')).toBe(false)
    expect(consumeSwap(MUSIC)).toBe(false)
  })

  test('warming the same home twice does not reload it', () => {
    noteLoad('a', 'https://m.youtube.com/')
    warmInactive('yt-music')
    noteLoad('b', 'https://music.youtube.com/')
    warmInactive('yt-music')
    // Still ready: asking again must not put the slot back into loading.
    expect(canSwapTo('yt-music')).toBe(true)
  })

  test('a slot parked on a video is not the home it is offered as', () => {
    noteLoad('a', 'https://m.youtube.com/')
    warmInactive('yt-music')
    noteLoad('b', 'https://music.youtube.com/watch?v=abc')

    expect(canSwapTo('yt-music')).toBe(false)
    expect(takeWarm('yt-music', MUSIC)).toBe(false)
  })

  test('a slot parked on a video of the right site is not asked to reload', () => {
    // Reloading would fight a home page that redirects itself to a browse page,
    // so the slot is left alone and the switch takes the normal path instead.
    noteLoad('a', 'https://m.youtube.com/')
    warmInactive('yt-music')
    noteLoad('b', 'https://music.youtube.com/watch?v=abc')

    expect(needsLoad('b', 'yt-music')).toBe(false)
    expect(canSwapTo('yt-music')).toBe(false)
  })

  test('a switch there and back leaves both slots holding their own page', () => {
    noteLoad('a', 'https://m.youtube.com/')
    warmInactive('yt-music')
    noteLoad('b', 'https://music.youtube.com/')

    expect(takeWarm('yt-music', MUSIC)).toBe(true)
    expect(browseSwap$.active.get()).toBe('b')
    expect(takeWarm('yt', VIDEO)).toBe(true)
    expect(browseSwap$.active.get()).toBe('a')
    // Neither slot was reloaded on the way, which is the whole point.
    expect(browseSwap$.aReady.get()).toBe(true)
    expect(browseSwap$.bReady.get()).toBe(true)
    expect(browseSwap$.aAtHome.get()).toBe(true)
    expect(browseSwap$.bAtHome.get()).toBe(true)
  })

  test('a slot that holds nothing has to be loaded', () => {
    noteLoad('a', 'https://m.youtube.com/')
    expect(needsLoad('b', 'yt-music')).toBe(true)
    expect(needsLoad('b', null)).toBe(false)
    warmInactive('yt-music')
    expect(browseSwap$.warm.get()).toBe('yt-music')
  })

  test('warming does not ask again for a page that is already there', () => {
    noteLoad('a', 'https://m.youtube.com/')
    warmInactive('yt-music')
    noteLoad('b', 'https://music.youtube.com/')

    expect(needsLoad('b', 'yt-music')).toBe(false)
    expect(browseSwap$.bReady.get()).toBe(true)
  })
})
