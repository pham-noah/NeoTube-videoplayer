import { observable } from '@legendapp/state'
import { syncObservable } from '@legendapp/state/sync'
import { ObservablePersistMMKV } from '@legendapp/state/persist-plugins/mmkv'
import type { HistoryFilter } from '@/lib/history-group'

/*
 * Which filter the history sheet was left on, per home.
 *
 * Youtube and Youtube Music keep separate histories, so they keep separate
 * filters: choosing "Yesterday" in one and opening the other used to land on a
 * group that may not exist there at all. A missing or stale value is not a
 * problem -- resolveHistoryFilter falls back to "All" whenever the remembered
 * group has emptied out or the day rolled over.
 *
 * Kept out of settings$ on purpose: this is where the sheet was, not a
 * preference anyone would look for in a settings list, and it must never take
 * part in the settings shape version.
 */
export const historyFilter$ = observable<{ yt: HistoryFilter | null; 'yt-music': HistoryFilter | null }>({
  yt: null,
  'yt-music': null,
})

syncObservable(historyFilter$, {
  persist: {
    name: 'history-filter',
    plugin: ObservablePersistMMKV,
  },
})
