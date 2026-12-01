import { ObservableHint, computed, observable } from '@legendapp/state'
import { getBookmarkUrls } from './bookmarks'

/**
 * Saved-video URLs, rebuilt once per bookmark change instead of once per row.
 *
 * `HistoryItem` and `FeedItem` read this inside every mounted row. While `urls` was a
 * plain method each row rebuilt the whole Set from `bookmarks$`: one mount pass of 130
 * rows cost 185 ms of pure JS with 1000 saved videos, on every bookmark change. As a
 * computed the Set is built once and every row reads the shared value.
 */
export const library$ = observable({
  urls: computed(() => ObservableHint.opaque(getBookmarkUrls())),
})
