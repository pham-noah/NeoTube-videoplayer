import { settings$ } from '@/states/settings'
import { noAdWatchUrl } from './no-ad-request'
import { isAndroid, isIos } from './utils'
import { navigationUrl } from './yt-music'

export function watchLoadUrl(url: string) {
  // Called directly by the split view and the cookie modal, which do not go
  // through states/ui's updateUrl -- so the music rewrite happens here too.
  url = navigationUrl(url)
  if (!isAndroid && !isIos) return url
  try {
    return noAdWatchUrl(url, settings$.blockAds.peek() !== false) || url
  } catch {
    return url
  }
}
