/*
 * The id in a watch link, and nothing else.
 *
 * It lives on its own because both the app and the injected content script need
 * it, and a module the page loads must not reach a store: lib/last-playing, which
 * used to hold this, imports the history store.
 */
// The rows in YouTube's own markup carry href="/watch?v=..." -- a relative path,
// which `new URL` throws on. The id came back empty for every row on the mobile
// site, so the feed marks never painted there; a base is all it takes.
const BASE = 'https://www.youtube.com'

export function getVideoIdFromUrl(url: string) {
  if (!url) {
    return ''
  }
  try {
    return new URL(url, BASE).searchParams.get('v') || ''
  } catch {
    return ''
  }
}
