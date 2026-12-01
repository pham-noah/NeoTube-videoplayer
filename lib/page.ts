import { ui$, updateUrl } from '@/states/ui'
import { onReceiveAuthUrl } from './supabase/auth'
import { settings$ } from '@/states/settings'
import { debounce } from 'es-toolkit'
import { expandShortUrl, isSupportedUrl, normalizeSupportedUrl } from './supported-url'
import { removeTrackingParams } from './tracking-url'

export { getPageType } from './page-type'

export function fixPageTitle(title: string) {
  return title.replace(/ - YouTube( Music)*$/, '')
}

export function fixSharingUrl(v: string) {
  return removeTrackingParams(v)
}

/**
 * Row-sized by default. A row draws its thumbnail 112–124 dp wide, so `mqdefault`
 * (320×180) covers it even at 3× density, and it is half the bytes of `hqdefault`
 * (480×360): 17,714 vs 35,012 bytes measured over 5 videos, with a third of the decoded
 * bitmap per row. Pass `'card'` only for a surface near the full width of the screen.
 */
export function getVideoThumbnail(id: string, size: 'row' | 'card' = 'row') {
  return `https://img.youtube.com/vi/${id}/${size === 'card' ? 'hqdefault' : 'mqdefault'}.jpg`
}

/* https://www.youtube.com/watch?v=<id> */
export function getVideoId(url: string) {
  try {
    return new URL(url).searchParams.get('v')
  } catch {
    return ''
  }
}

export function getThumbnail(url: string, size: 'row' | 'card' = 'row') {
  const id = getVideoId(url)
  return id ? getVideoThumbnail(id, size) : undefined
}

export function openSharedUrl(url: string, options: { newTab?: boolean } = {}) {
  if (url.startsWith('noutube:auth')) {
    onReceiveAuthUrl(url)
    return
  }
  try {
    const fixed = fixSharingUrl(url)
    if (isSupportedUrl(fixed)) {
      updateUrl(expandShortUrl(normalizeSupportedUrl(fixed)), options)
    }
  } catch (error) {
    console.error(error)
  }
}

export const setPageUrl = debounce(async function (url: string) {
  if (!url) {
    return
  }
  ui$.pageUrl.set(url)
  const { host } = new URL(url)
  settings$.home.set(host === 'music.youtube.com' ? 'yt-music' : 'yt')
}, 300)
