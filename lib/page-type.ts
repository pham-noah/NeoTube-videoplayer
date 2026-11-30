const starrableTypes = ['channel', 'playlist', 'podcast', 'shorts', 'watch']
const nonChannelSingleSegmentTypes = ['results']
const legacyChannelTypes = ['c', 'user']

export type PageType = { home: string; type: string; canStar: boolean }

// `new URL()` allocates, and the feeds sheet asks about every saved url again on
// each render -- hundreds of parses per keystroke. A url always means the same
// page, so the answer can be remembered. The map is cleared rather than evicted,
// which bounds it at a library-sized size instead of letting it creep.
const cache = new Map<string, PageType | undefined>()
const CACHE_LIMIT = 1024

export function getPageType(url: string): PageType | undefined {
  if (!url) {
    return
  }
  if (cache.has(url)) {
    return cache.get(url)
  }
  const value = computePageType(url)
  if (cache.size >= CACHE_LIMIT) {
    cache.clear()
  }
  cache.set(url, value)
  return value
}

function computePageType(url: string): PageType | undefined {
  let host, pathname
  try {
    ;({ host, pathname } = new URL(url))
  } catch (e) {
    console.error(e)
    return
  }
  let home
  if (host === 'music.youtube.com') {
    home = 'yt-music'
  } else if (['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(host)) {
    home = 'yt'
  }
  if (!home) {
    return
  }
  let type = pathname.slice(1).split('/')[0]
  if (legacyChannelTypes.includes(type)) {
    type = 'channel'
  }
  let canStar = starrableTypes.includes(type)

  if (
    !canStar &&
    (type.startsWith('@') ||
      (!!type && pathname.split('/').length === 2 && !nonChannelSingleSegmentTypes.includes(type)))
  ) {
    type = 'channel'
    canStar = true
  }
  return { home, type, canStar }
}
