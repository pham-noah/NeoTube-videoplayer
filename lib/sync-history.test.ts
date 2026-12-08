import { describe, expect, it } from 'bun:test'
import type { History } from '@/states/history'
import {
  getHistoryDocument,
  getHistorySignature,
  HISTORY_SYNC_LIMIT,
  mergeHistoryDocument,
  type HistoryDocument,
} from './sync-history'

const entry = (id: string, updatedAt: number, current = 0): History => ({
  id,
  videoId: id,
  url: `https://www.youtube.com/watch?v=${id}`,
  title: id,
  duration: 600,
  current,
  updatedAt,
})

const doc = (entries: History[]): HistoryDocument => ({ entries })

describe('getHistoryDocument', () => {
  it('sends the newest entries, newest first', () => {
    const document = getHistoryDocument([entry('old', 1), entry('new', 3), entry('mid', 2)])

    expect(document.entries.map((row) => row.id)).toEqual(['new', 'mid', 'old'])
  })

  it('cuts at the sync limit', () => {
    const entries = Array.from({ length: HISTORY_SYNC_LIMIT + 50 }, (_, index) => entry(`v${index}`, index))

    const document = getHistoryDocument(entries)

    expect(document.entries).toHaveLength(HISTORY_SYNC_LIMIT)
    expect(document.entries[0].id).toBe(`v${HISTORY_SYNC_LIMIT + 49}`)
  })

  it('gives plain JSON', () => {
    const document = getHistoryDocument([entry('a', 1)])

    expect(JSON.parse(JSON.stringify(document))).toEqual(document)
  })
})

describe('getHistorySignature', () => {
  it('is the same for the same history', () => {
    expect(getHistorySignature([entry('a', 1, 10)])).toBe(getHistorySignature([entry('a', 1, 10)]))
  })

  it('moves when a position moves', () => {
    expect(getHistorySignature([entry('a', 1, 10)])).not.toBe(getHistorySignature([entry('a', 1, 11)]))
  })

  it('ignores entries past the limit, which do not travel', () => {
    const entries = Array.from({ length: HISTORY_SYNC_LIMIT + 1 }, (_, index) => entry(`v${index}`, index))
    const beyond = entries.map((row, index) => (index === 0 ? { ...row, current: 99 } : row))

    expect(getHistorySignature(beyond)).toBe(getHistorySignature(entries))
  })
})

describe('mergeHistoryDocument', () => {
  it('takes the copy that got further, so playback resumes there', () => {
    const merged = mergeHistoryDocument(undefined, doc([entry('a', 100, 30)]), doc([entry('a', 200, 240)]))

    expect(merged.entries[0].current).toBe(240)
  })

  it('keeps an entry only one device watched', () => {
    const merged = mergeHistoryDocument(doc([]), doc([entry('here', 10)]), doc([entry('there', 20)]))

    expect(merged.entries.map((row) => row.id)).toEqual(['there', 'here'])
  })

  it('does not resurrect an entry both sides had and one side dropped for good', () => {
    // Neither copy is the shared one any more, so the surviving side wins.
    const base = doc([entry('a', 100)])
    const merged = mergeHistoryDocument(base, doc([]), doc([entry('a', 150)]))

    expect(merged.entries.map((row) => row.id)).toEqual(['a'])
  })

  it('resolves two copies of one entry rather than listing it twice', () => {
    const merged = mergeHistoryDocument(doc([entry('a', 100)]), doc([entry('a', 100)]), doc([entry('a', 100)]))

    expect(merged.entries).toHaveLength(1)
  })

  it('keeps the merged list capped', () => {
    const entries = Array.from({ length: HISTORY_SYNC_LIMIT }, (_, index) => entry(`here${index}`, index))
    const others = Array.from({ length: HISTORY_SYNC_LIMIT }, (_, index) => entry(`there${index}`, index + 1000))

    const merged = mergeHistoryDocument(undefined, doc(entries), doc(others))

    expect(merged.entries).toHaveLength(HISTORY_SYNC_LIMIT)
    expect(merged.entries[0].id).toBe(`there${HISTORY_SYNC_LIMIT - 1}`)
  })
})
