import { syncState, when } from '@legendapp/state'
import { queue$ } from '@/states/queue'
import { ResourceSyncMeta, syncMeta$ } from '@/states/sync-meta'
import { getQueueDocument, mergeQueueDocument, type QueueDocument } from '@/lib/sync-queue'
import { DocumentSyncer } from './document-base'

class QueueSyncer extends DocumentSyncer<QueueDocument> {
  NAME = 'queue'
  TABLE_NAME = 'nou_queue'
  pushWhenRemoteMissing = true

  isPersistLoaded = () =>
    when(() => syncState(queue$).isPersistLoaded.get() && syncState(syncMeta$).isPersistLoaded.get())

  getValue() {
    return getQueueDocument(queue$.peek())
  }

  setValue(value: QueueDocument) {
    queue$.assign({
      bookmarks: value.bookmarks ?? [],
      lastPlayedUrl: value.lastPlayedUrl ?? '',
      lastPlayedEnded: Boolean(value.lastPlayedEnded),
    })
  }

  // An empty queue is the normal state of a device that has not queued anything
  // yet, so it never replaces one that has.
  hasMeaningfulLocalValue(value: QueueDocument) {
    return value.bookmarks.length > 0
  }

  merge(base: QueueDocument | undefined, local: QueueDocument, remote: QueueDocument) {
    return { value: mergeQueueDocument(base, local, remote), lost: false }
  }

  getMeta() {
    return syncMeta$.queue.peek()
  }

  setMeta(meta: Partial<ResourceSyncMeta<QueueDocument>>) {
    syncMeta$.queue.assign(meta)
  }
}

export const queueSyncer = new QueueSyncer()
