import { isYTMusicUrl, videoSiteUrl } from '../lib/yt-music-url'

/* Same string as noutubeSettingsEvent in content/noutube.ts, repeated here
 * because that module touches `window` as it loads and this one is unit-tested
 * outside a browser. */
const SETTINGS_EVENT = 'noutube:settings'

/*
 * The app rewrites the URLs it loads, but a link inside a description, a
 * channel page or a feed navigates inside the WebView and never asks the app.
 * So the page does the same rewrite at the click, and a document that is
 * already on the music site hands itself over once it has the settings.
 *
 * Both halves are inert while YouTube Music is switched on: nothing registers a
 * listener that does anything, so the music site behaves exactly as before.
 */

type SettingsHost = {
  NouTube?: { getSettings?: () => Record<string, unknown> | undefined }
}

export const ytMusicHidden = (win: Window & typeof globalThis) =>
  (win as unknown as SettingsHost).NouTube?.getSettings?.()?.hideYTMusic !== false

const targetFor = (href: string) => videoSiteUrl(href, 'https://m.youtube.com')

export function installNoYTMusic(doc: Document = document, win: Window & typeof globalThis = window) {
  const redirectSelf = () => {
    if (!ytMusicHidden(win)) return
    if (win.location.hostname !== 'music.youtube.com') return
    // A replace, not an assign: the music page should not be in the history the
    // back button walks into.
    win.location.replace(targetFor(win.location.href))
  }

  doc.addEventListener(
    'click',
    (event) => {
      if (!ytMusicHidden(win)) return
      const anchor = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      const href = anchor?.href
      if (!href || !isYTMusicUrl(href)) return
      // Capture, and cancelled: YouTube's own delegate would otherwise route it
      // through its SPA, which navigates without ever coming back to the app.
      event.preventDefault()
      event.stopPropagation()
      win.location.assign(targetFor(href))
    },
    true,
  )

  // The settings arrive with the first push, which is after this runs on the
  // music site; one event is enough to send it over.
  win.addEventListener(SETTINGS_EVENT, redirectSelf)
  redirectSelf()
}
