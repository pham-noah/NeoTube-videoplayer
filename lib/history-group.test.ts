import { describe, expect, test } from 'bun:test'
import {
  filterHistorySections,
  groupHistoryByDay,
  HISTORY_FILTER_ALL,
  HISTORY_FILTER_WATCHING,
  resolveHistoryFilter,
  watchingSection,
} from './history-group'
import type { History } from '@/states/history'

const now = new Date(2026, 10, 26, 15, 0, 0) // Thu 26 Nov 2026, 15:00 local

function entry(id: string, when: Date): History {
  return {
    id,
    videoId: id,
    url: `https://www.youtube.com/watch?v=${id}`,
    title: id,
    duration: 60,
    current: 0,
    updatedAt: when.getTime(),
  }
}

const local = (day: number, hour = 12) => new Date(2026, 10, day, hour, 0, 0)

describe('groupHistoryByDay', () => {
  test('buckets by calendar day, not by rolling 24 hours', () => {
    const sections = groupHistoryByDay(
      [entry('a', local(26, 9)), entry('b', local(25, 23)), entry('c', local(22)), entry('d', local(1))],
      now,
    )
    expect(sections.map((s) => s.key)).toEqual(['today', 'yesterday', 'thisWeek', 'older'])
    expect(sections[0].data.map((x) => x.id)).toEqual(['a'])
    expect(sections[1].data.map((x) => x.id)).toEqual(['b'])
    expect(sections[2].data.map((x) => x.id)).toEqual(['c'])
    expect(sections[3].data.map((x) => x.id)).toEqual(['d'])
  })

  test('drops empty sections instead of rendering bare headers', () => {
    const sections = groupHistoryByDay([entry('a', local(26))], now)
    expect(sections).toHaveLength(1)
    expect(sections[0].key).toBe('today')
  })

  test('keeps entries from a backwards clock in the first section', () => {
    const sections = groupHistoryByDay([entry('future', local(28))], now)
    expect(sections[0].key).toBe('today')
  })

  test('preserves the incoming order inside a bucket', () => {
    const sections = groupHistoryByDay([entry('first', local(26, 14)), entry('second', local(26, 8))], now)
    expect(sections[0].data.map((x) => x.id)).toEqual(['first', 'second'])
  })

  test('returns nothing for an empty history', () => {
    expect(groupHistoryByDay([], now)).toEqual([])
  })
})

describe('history tabs', () => {
  const sections = groupHistoryByDay(
    [entry('a', local(26, 9)), entry('b', local(25, 23)), entry('c', local(22)), entry('d', local(1))],
    now,
  )

  test('"all" keeps every group in order', () => {
    expect(filterHistorySections(sections, HISTORY_FILTER_ALL).map((s) => s.key)).toEqual([
      'today',
      'yesterday',
      'thisWeek',
      'older',
    ])
  })

  test('a group tab shows that group alone', () => {
    const older = filterHistorySections(sections, 'older')
    expect(older).toHaveLength(1)
    expect(older[0].data.map((x) => x.id)).toEqual(['d'])
  })

  test('a group that no longer exists falls back to all', () => {
    const onlyToday = groupHistoryByDay([entry('a', local(26))], now)
    expect(resolveHistoryFilter(onlyToday, 'older')).toBe(HISTORY_FILTER_ALL)
    expect(resolveHistoryFilter(onlyToday, 'today')).toBe('today')
    expect(resolveHistoryFilter(onlyToday, HISTORY_FILTER_ALL)).toBe(HISTORY_FILTER_ALL)
  })

  test('the watching tab survives the days it spans, and disappears with its last entry', () => {
    expect(resolveHistoryFilter(sections, HISTORY_FILTER_WATCHING, 3)).toBe(HISTORY_FILTER_WATCHING)
    expect(resolveHistoryFilter(sections, HISTORY_FILTER_WATCHING, 0)).toBe(HISTORY_FILTER_ALL)
  })

  test('the watching group is one section, not a day filter', () => {
    const watching = watchingSection([entry('a', local(26)), entry('d', local(26))])
    expect(watching.key).toBe(HISTORY_FILTER_WATCHING)
    expect(watching.data.map((x) => x.id)).toEqual(['a', 'd'])
    // Asking the day filter for it returns the days untouched rather than nothing.
    expect(filterHistorySections(sections, HISTORY_FILTER_WATCHING)).toHaveLength(sections.length)
  })
})
