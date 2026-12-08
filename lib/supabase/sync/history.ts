import { syncState, when } from '@legendapp/state'
import { history$ } from '@/states/history'
import { ResourceSyncMeta, syncMeta$ } from '@/states/sync-meta'
import { getHistoryDocument, mergeHistoryDocument, type HistoryDocument } from '@/lib/sync-history'
import { DocumentSyncer } from './document-base'

class HistorySyncer extends DocumentSyncer<HistoryDocument> {
  NAME = 'history'
  TABLE_NAME = 'nou_history'
  pushWhenRemoteMissing = true
  // Playback moves a position every few seconds and each move is a write here;
  // five seconds would make a watching session a stream of uploads. A minute
  // still means the other device has the place to resume from by the time it is
  // picked up.
  delayMs = 60 * 1000

  isPersistLoaded = () =>
    when(() => syncState(history$).isPersistLoaded.get() && syncState(syncMeta$).isPersistLoaded.get())

  getValue() {
    return getHistoryDocument(history$.bookmarks.peek())
  }

  setValue(value: HistoryDocument) {
    history$.bookmarks.set(Array.isArray(value.entries) ? value.entries : [])
  }

  hasMeaningfulLocalValue(value: HistoryDocument) {
    return value.entries.length > 0
  }

  merge(base: HistoryDocument | undefined, local: HistoryDocument, remote: HistoryDocument) {
    return { value: mergeHistoryDocument(base, local, remote), lost: false }
  }

  getMeta() {
    return syncMeta$.history.peek()
  }

  setMeta(meta: Partial<ResourceSyncMeta<HistoryDocument>>) {
    syncMeta$.history.assign(meta)
  }
}

export const historySyncer = new HistorySyncer()
