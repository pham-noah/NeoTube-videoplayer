import { describe, expect, test } from 'bun:test'
import { unreadFeedBadge, unreadFeedCount } from './feed-unread'

const at = (iso: string) => ({ created_at: new Date(iso) })

describe('unreadFeedCount', () => {
  const seen = new Date('2026-11-20T12:00:00Z').valueOf()
  const items = [at('2026-11-21T09:00:00Z'), at('2026-11-20T18:00:00Z'), at('2026-11-19T09:00:00Z')]

  test('counts what was published after the list was last read', () => {
    expect(unreadFeedCount(items, seen)).toBe(2)
  })

  test('a feed never opened reports nothing instead of everything', () => {
    expect(unreadFeedCount(items, 0)).toBe(0)
    expect(unreadFeedCount(items, null)).toBe(0)
  })

  test('an unreadable date is not new', () => {
    expect(unreadFeedCount([{ created_at: 'not a date' as unknown as Date }], seen)).toBe(0)
  })

  test('the count is capped', () => {
    const many = Array.from({ length: 130 }, () => at('2026-11-25T09:00:00Z'))
    expect(unreadFeedCount(many, seen)).toBe(99)
  })
})

describe('unreadFeedBadge', () => {
  test('nothing to say is not a badge', () => {
    expect(unreadFeedBadge(0)).toBeNull()
  })

  test('says the number, and stops saying it past the cap', () => {
    expect(unreadFeedBadge(4)).toBe('4')
    expect(unreadFeedBadge(99)).toBe('99')
    expect(unreadFeedBadge(120)).toBe('99+')
  })
})
