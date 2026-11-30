/*
 * A feed item's publish date as a number.
 *
 * `created_at` is a Date while the app is running and an ISO string once the
 * store has been written to MMKV/IndexedDB and read back, so `created_at.valueOf()`
 * is a number on the first run and the string itself after a restart. Comparing
 * that against a timestamp silently answers "no": the unread badge in the header
 * counted nothing on a cold start, and the per-channel counts disagreed with it
 * in the opposite direction. Every comparison goes through here instead.
 */
export type FeedTime = Date | string | number | null | undefined

export function feedTimestamp(value: FeedTime): number {
  if (value instanceof Date) {
    return value.valueOf()
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0
  }
  if (typeof value === 'string' && value) {
    const time = new Date(value).valueOf()
    return Number.isFinite(time) ? time : 0
  }
  return 0
}
