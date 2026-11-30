import { observable } from '@legendapp/state'
import { getPageType } from '@/lib/page-type'

/*
 * Two browsing slots, so the home switcher can be a flip instead of a boot.
 *
 * YouTube Music takes about four times as long as the video site to build its
 * own page (measured: 1.8 s vs 0.45 s document complete, 2400 vs 210 DOM
 * nodes), and none of that is ours to optimise -- but the wait only exists
 * because the switch throws the loaded page away and loads the other one from
 * nothing. Keeping the other home in the idle slot means the toggle usually
 * only has to swap which one is on screen.
 *
 * Everything here is a hint: `takeWarm` returning false sends the caller down
 * the old path, so a slot that is not where we think it is costs a normal
 * navigation, never a wrong page.
 */
export type BrowseHome = 'yt' | 'yt-music'
export type BrowseSlot = 'a' | 'b'

interface SwapState {
  active: BrowseSlot
  // What each slot is showing, and whether its document has finished loading.
  a: BrowseHome | null
  b: BrowseHome | null
  aReady: boolean
  bReady: boolean
  // Whether the slot is on the home page itself, not merely on that site: a
  // slot left on a video is worth keeping warm, but it is not the page the home
  // button promises.
  aAtHome: boolean
  bAtHome: boolean
  // What the idle slot has been asked to load; null while it holds nothing.
  warm: BrowseHome | null
  // Set by `takeWarm` so the url observer can tell an already-loaded page from
  // one that still has to be navigated to -- and which page that was: the
  // observer sees every url change, including the ones the flip did not make.
  swapped: boolean
  swapUrl: string | null
}

export const browseSwap$ = observable<SwapState>({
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

export const otherSlot = (slot: BrowseSlot): BrowseSlot => (slot === 'a' ? 'b' : 'a')

export function homeOfUrl(url: string | null | undefined): BrowseHome | null {
  if (!url) {
    return null
  }
  try {
    const home = getPageType(url)?.home
    return home === 'yt' || home === 'yt-music' ? home : null
  } catch {
    return null
  }
}

export const otherHome = (home: BrowseHome): BrowseHome => (home === 'yt' ? 'yt-music' : 'yt')

export const homeUrl = (home: BrowseHome): string =>
  home === 'yt-music' ? 'https://music.youtube.com/' : 'https://m.youtube.com/'

function isHomePageUrl(url: string | null | undefined): boolean {
  if (!url) {
    return false
  }
  try {
    const { pathname } = new URL(url)
    return pathname === '/' || pathname === ''
  } catch {
    return false
  }
}

export function noteLoad(slot: BrowseSlot, url: string | null | undefined) {
  browseSwap$[slot].set(homeOfUrl(url))
  browseSwap$[`${slot}AtHome`].set(isHomePageUrl(url))
  browseSwap$[`${slot}Ready`].set(true)
}

/**
 * Whether `slot` has to be loaded with `home` at all -- it holds nothing, or it
 * holds the other site. A slot that already holds this site is left alone even
 * if it is parked on a video: reloading it would fight a home page that
 * redirects itself to one, and `canSwapTo` already refuses to flip to it, so
 * the switch simply takes the normal path once.
 */
export function needsLoad(slot: BrowseSlot, home: BrowseHome | null): boolean {
  if (!home) {
    return false
  }
  return browseSwap$[slot].peek() !== home
}

/** Ask the slot that is not on screen to hold `home`. */
export function warmInactive(home: BrowseHome | null) {
  if (!home) {
    return
  }
  const slot = otherSlot(browseSwap$.active.peek())
  if (!needsLoad(slot, home)) {
    return
  }
  browseSwap$.warm.set(home)
}

/** The idle slot is holding `home`, fully loaded: the switch can just flip. */
export function canSwapTo(home: BrowseHome): boolean {
  const state = browseSwap$.peek()
  const slot = otherSlot(state.active)
  // On the home page, not just on that site: the switch says it is taking you
  // to the home, and a slot parked on a video would not be.
  return state[slot] === home && state[`${slot}Ready`] && state[`${slot}AtHome`]
}

export function takeWarm(home: BrowseHome, targetUrl: string): boolean {
  if (!canSwapTo(home)) {
    return false
  }
  const state = browseSwap$.peek()
  const previous = state[state.active]
  browseSwap$.active.set(otherSlot(state.active))
  // The slot we left is still holding the page we came from, so the way back is
  // a flip as well -- which is what makes the toggle feel like two tabs.
  browseSwap$.warm.set(previous)
  browseSwap$.swapped.set(true)
  browseSwap$.swapUrl.set(targetUrl)
  return true
}

/**
 * True once, for the url observer: `url` is the page the flip already shows.
 *
 * The latch is cleared whatever `url` turns out to be. The observer sees every
 * url change, and the flip only owns one of them -- if the address the switch
 * wrote was the address the page already had, nothing is emitted for it and the
 * latch would otherwise sit there and swallow the next real navigation, which
 * is a page that never loads.
 */
export function consumeSwap(url: string): boolean {
  const armed = browseSwap$.swapped.peek()
  browseSwap$.swapped.set(false)
  return armed && browseSwap$.swapUrl.peek() === url
}
