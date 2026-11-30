import { isPlayed } from './history-record'
import { getPageType } from './page-type'

export type HistoryLike = {
  url?: string
  title?: string | null
  current?: number
  duration?: number
}

/*
 * What a home's history tab shows. The home owns the list -- a video site entry
 * is not a music entry -- and music only shows what was played. Both rules live
 * here rather than in the sheet so the gate that writes entries
 * (lib/history-record.ts) and the list that reads them cannot drift apart.
 */
export function filterHomeHistory<T extends HistoryLike>(items: T[], home: string, query = ''): T[] {
  const needle = query.trim().toLowerCase()
  return items.filter((entry) => {
    if (!entry.url || getPageType(entry.url)?.home !== home) {
      return false
    }
    if (home === 'yt-music' && !isPlayed(entry)) {
      return false
    }
    return !needle || (entry.title ?? '').toLowerCase().includes(needle)
  })
}
