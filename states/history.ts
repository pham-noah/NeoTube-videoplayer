import { observable } from '@legendapp/state'
import { syncObservable } from '@legendapp/state/sync'
import { ObservablePersistMMKV } from '@legendapp/state/persist-plugins/mmkv'
import { genId, isWeb } from '@/lib/utils'
import { getIndexedDBPlugin } from './indexeddb'
// page-type rather than lib/page: the latter pulls in states/ui and with it a
// states/tabs import cycle.
import { getPageType } from '@/lib/page-type'
import { holdsPlayedEntry, isWorthRecording } from '@/lib/history-record'
import { settings$ } from './settings'

const LIMIT = 1000

export interface History {
  id: string
  videoId: string
  url: string
  title: string
  thumbnail?: string
  duration: number
  current: number
  updatedAt: number
}

interface Store {
  bookmarks: History[]
  urls: () => Set<string>
  size: () => number
  removeHistory: (history: History) => void
  addHistory: (history: Partial<History>) => void
  restoreHistory: (entries: History[]) => void
  markFinished: (history: History) => void
  setProgress: (history: History, current: number) => void
}

// The same video watched on YouTube and on YouTube Music is two entries: the
// modal splits the list by home, so keying on the video id alone would let one
// take the other's url over and disappear from the list it was in.
const getKey = (entry: Pick<History, 'videoId' | 'url'>) => `${entry.videoId}|${getPageType(entry.url)?.home || ''}`

export const history$ = observable<Store>({
  bookmarks: [],
  urls: (): Set<string> => {
    return new Set(history$.bookmarks.get().map((x) => x.url))
  },
  size: (): number => {
    return history$.urls().size
  },
  // A row from the list is an observable, and its id is an observable too: it
  // compares equal to the string it holds only when it is coerced. Reading it
  // as a string here is what makes remove, finish and their undos find the row.
  removeHistory: (history) => {
    const id = String(history.id)
    const filtered = history$.bookmarks.get().filter((x) => x.id !== id)
    history$.bookmarks.set(filtered)
  },
  addHistory: (partial) => {
    // Read at the write boundary: a progress event queued before the user
    // disabled history must not add or update an entry afterwards.
    if (!settings$.keepHistory.peek()) return
    // A spread would let an explicit undefined wipe a field the entry already
    // had, which is never what a partial update means here.
    const history = Object.fromEntries(
      Object.entries(partial).filter(([, value]) => value !== undefined),
    ) as Partial<History>
    const bookmarks = history$.bookmarks.get()
    if (!history.videoId || !history.url) {
      return
    }

    const key = getKey(history as History)
    const home = getPageType(history.url || '')?.home ?? null
    // Every tick of the video being watched lands on the newest entry, so that
    // one is checked on its own before parsing the url of all the others.
    if (bookmarks[0] && getKey(bookmarks[0]) == key) {
      if (holdsPlayedEntry(bookmarks[0], { home, current: history.current, duration: history.duration })) {
        return
      }
      history$.bookmarks[0].assign({
        ...history,
        updatedAt: Date.now(),
      })
      return
    }

    // Matching only the newest entry would file every revisit as a new one, so
    // going back and forth between two videos fills the list with duplicates.
    const index = bookmarks.findIndex((x) => getKey(x) == key)

    const existing = index > 0 ? bookmarks[index] : undefined
    if (existing && holdsPlayedEntry(existing, { home, current: history.current, duration: history.duration })) {
      return
    }
    // YouTube Music's radio reports a position for every track it moves past,
    // so a new entry there waits until the track has actually played; see
    // lib/history-record.ts. Video pages record on open, as they always have.
    if (
      !isWorthRecording({
        home,
        current: Number(history.current) || 0,
        duration: Number(history.duration) || 0,
        isNew: !existing,
      })
    ) {
      return
    }
    const next = {
      id: genId(),
      videoId: '',
      url: '',
      title: '',
      duration: 0,
      current: 0,
      // A rewatch keeps the entry it already had -- the payload only carries
      // what the player could read this tick.
      ...existing,
      ...history,
      updatedAt: Date.now(),
    } as History
    const rest = index > 0 ? bookmarks.filter((_, i) => i != index) : bookmarks
    history$.bookmarks.set([next, ...rest].slice(0, LIMIT))
  },
  restoreHistory: (entries) => {
    const current = history$.bookmarks.get()
    // Undo runs seconds later, with playback still recording: whatever has been
    // written since stays as it is, and only what is still missing comes back.
    const kept = new Set(current.flatMap((x) => [x.id, getKey(x)]))
    const restored = entries.filter((x) => !kept.has(x.id) && !kept.has(getKey(x)))
    if (!restored.length) {
      return
    }

    const next = [...current, ...restored].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    history$.bookmarks.set(next.slice(0, LIMIT))
  },
  // Playback writes `current` on every tick, so finishing by hand is a write of
  // the same field to the end of the video: the row, the Watching filter and the
  // home shelf all read one rule (lib/watch-progress) and cannot disagree.
  markFinished: (history) => {
    const duration = Number(history.duration) || 0
    if (!duration) return
    history$.setProgress(history, duration)
  },
  setProgress: (history, current) => {
    const id = String(history.id)
    const index = history$.bookmarks.get().findIndex((x) => x.id === id)
    if (index < 0) return
    history$.bookmarks[index].current.set(Number(current) || 0)
  },
})

if (isWeb) {
  syncObservable(history$, {
    persist: {
      plugin: getIndexedDBPlugin(),
      name: 'store',
      indexedDB: {
        itemID: 'history',
      },
    },
  })
} else {
  syncObservable(history$, {
    // One write covers the whole store up to its LIMIT, and opening a video
    // writes it several times in a row (the entry, its duration, then the first
    // progress tick). Serialising a thousand rows through the observable on each
    // of those is the app's only per-tick disk write; a second of debounce folds
    // the burst into one without putting a tick at risk.
    debounceSet: 1000,
    persist: {
      name: 'history',
      plugin: ObservablePersistMMKV,
    },
  })
}

/*
 * A row handed to the UI is an observable, and so is every field on it. Undo
 * restores a row seconds later and compares it with the list by id, where an
 * observable is never equal to the string it holds -- the row came back as an
 * empty shell instead of the entry that was removed. This returns the row the
 * store actually holds, as plain data, or null once it is gone.
 */
export function snapshotEntry(entry: { id?: unknown }): History | null {
  const id = String(entry?.id)
  return history$.bookmarks.get().find((x) => x.id === id) || null
}
