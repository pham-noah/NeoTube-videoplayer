import type { History } from '@/states/history'

export interface HistorySection {
  key: string
  titleKey: string
  data: History[]
}

/* Midnight of `now`, so "Today" means the calendar day and not the last 24h. */
function startOfDay(now: Date) {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
}

/*
 * History arrived as one flat list ordered by recency, which is fine for five
 * entries and unreadable for a hundred — the only way to tell yesterday from
 * last month was to read timestamps that are not shown. Day headers are the
 * cheapest way to make that scannable, and they cost no stored data.
 */
export function groupHistoryByDay(items: History[], now = new Date()): HistorySection[] {
  const today = startOfDay(now)
  const yesterday = startOfDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))
  const weekAgo = startOfDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6))

  const sections: HistorySection[] = [
    { key: 'today', titleKey: 'history.today', data: [] },
    { key: 'yesterday', titleKey: 'history.yesterday', data: [] },
    { key: 'thisWeek', titleKey: 'history.thisWeek', data: [] },
    { key: 'older', titleKey: 'history.older', data: [] },
  ]

  for (const item of items) {
    // A clock that moved backwards (or a restored backup) can leave entries in
    // the future; they belong at the top, not in a section of their own.
    if (item.updatedAt >= today) sections[0].data.push(item)
    else if (item.updatedAt >= yesterday) sections[1].data.push(item)
    else if (item.updatedAt >= weekAgo) sections[2].data.push(item)
    else sections[3].data.push(item)
  }

  // Empty headers for days with nothing in them are noise.
  return sections.filter((section) => section.data.length > 0)
}

export const HISTORY_FILTER_ALL = 'all'
/* Not a day group: everything that was not finished, whenever it was watched. */
export const HISTORY_FILTER_WATCHING = 'watching'
export type HistoryFilter =
  | typeof HISTORY_FILTER_ALL
  | typeof HISTORY_FILTER_WATCHING
  | 'today'
  | 'yesterday'
  | 'thisWeek'
  | 'older'

/*
 * The tabs above the list: one per group, in the order the list shows them.
 *
 * Reaching "Earlier" used to mean scrolling past every entry of today, yesterday
 * and this week. The groups are already known, so they are worth one tap each.
 */
export function filterHistorySections(sections: HistorySection[], filter: HistoryFilter): HistorySection[] {
  if (filter === HISTORY_FILTER_ALL || filter === HISTORY_FILTER_WATCHING) {
    return sections
  }
  return sections.filter((section) => section.key === filter)
}

/** Half-watched videos, in one group, so a Tuesday video is not buried under Thursday. */
export function watchingSection(items: History[]): HistorySection {
  return { key: HISTORY_FILTER_WATCHING, titleKey: 'history.watching', data: items }
}

/* A chosen group disappears the moment its last entry does (or the day rolls
 * over). The list then falls back to everything instead of going blank under a
 * tab that no longer exists. */
export function resolveHistoryFilter(
  sections: HistorySection[],
  filter: HistoryFilter,
  watchingCount = 0,
): HistoryFilter {
  if (filter === HISTORY_FILTER_ALL) {
    return HISTORY_FILTER_ALL
  }
  if (filter === HISTORY_FILTER_WATCHING) {
    return watchingCount > 0 ? HISTORY_FILTER_WATCHING : HISTORY_FILTER_ALL
  }
  return sections.some((section) => section.key === filter) ? filter : HISTORY_FILTER_ALL
}
