import { history$ } from '@/states/history'
import { withResumeTime, withoutResumeTime } from './resume-url'
import { isUnfinished, resumeUrl } from './watch-progress'

export { withResumeTime, withoutResumeTime }

// lib/page's getVideoId would drag states/ui, and with it a states/tabs import
// cycle, into this module; lib/video-id exists so the content script can use the
// same rule without pulling in a store at all.
export { getVideoIdFromUrl } from './video-id'

/** The last played video with its position baked into the url, when resuming it makes sense. */
export function getLastPlaying() {
  const last = history$.bookmarks[0].get()
  if (!last?.videoId || !last.url) {
    return undefined
  }
  // The same rule the history row and the shelf use: a video watched to the end
  // is restarted, not resumed.
  if (!isUnfinished(last)) {
    return undefined
  }
  return {
    videoId: last.videoId,
    url: resumeUrl(last.url, last),
    current: Number(last.current) || 0,
    // Carried so a caller holding the tab's own url (with its playlist params)
    // can apply the same rule to it instead of inventing a second one.
    duration: Number(last.duration) || 0,
  }
}
