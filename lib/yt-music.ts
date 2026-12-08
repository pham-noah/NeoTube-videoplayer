import { settings$ } from '@/states/settings'
import { isWeb } from './utils'
import { videoSiteUrl } from './yt-music-url'

/*
 * YouTube Music is a second site: its own shell, its own queue, and a first
 * paint three times slower than the video site's. With it switched off a music
 * link is not dropped -- a song someone shares should still play -- it is
 * rewritten onto the video site, which serves the same video and playlist pages.
 */

export const videoSiteHome = () => (isWeb ? 'https://www.youtube.com' : 'https://m.youtube.com')

export const ytMusicHidden = () => settings$.hideYTMusic.peek() !== false

/* Every navigation in the app passes through here rather than each caller
 * deciding, so a link from a description, history, a bookmark or a share all
 * land in the same place. */
export const navigationUrl = (url: string) => (ytMusicHidden() ? videoSiteUrl(url, videoSiteHome()) : url)
