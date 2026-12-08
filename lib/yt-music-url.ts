/*
 * Pure URL work, no settings and no platform: the app bundle and the content
 * script both rewrite music links, and the page cannot import the settings
 * store. Everything here is string in, string out.
 */

export const YT_MUSIC_HOST = 'music.youtube.com'
export const VIDEO_HOST = 'm.youtube.com'

export const isYTMusicUrl = (url?: string | null) => {
  if (!url) return false
  try {
    return new URL(url).hostname === YT_MUSIC_HOST
  } catch {
    return false
  }
}

/* Only /watch and /playlist mean the same thing over there; /browse, /explore,
 * /library and /search are the music app's own furniture, so those land on the
 * video site's home instead of a 404. */
const PORTABLE_PATH = /^\/(watch|playlist)(\/|\?|$)/

export const videoSiteUrl = (url: string, home = `https://${VIDEO_HOST}`): string => {
  try {
    const parsed = new URL(url)
    if (parsed.hostname !== YT_MUSIC_HOST) return url
    if (!PORTABLE_PATH.test(parsed.pathname)) return `${home}/`
    return `${home}${parsed.pathname}${parsed.search}${parsed.hash}`
  } catch {
    return url
  }
}
