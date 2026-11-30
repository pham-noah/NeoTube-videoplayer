import { describe, expect, test } from 'bun:test'
import { whenOptions, whenShape } from './history-when'

const now = new Date(2026, 2, 12, 21, 41) // Thursday, 12 March 2026, 21:41 local

const at = (day: number, hour = 10) => new Date(2026, 2, day, hour, 0).getTime()

describe('whenShape', () => {
  test('anything since midnight is shown as a clock time', () => {
    expect(whenShape(at(12, 0), now)).toBe('time')
    expect(whenShape(at(12, 21), now)).toBe('time')
  })

  test('an entry from a clock that ran ahead still counts as today', () => {
    expect(whenShape(now.getTime() + 60 * 60 * 1000, now)).toBe('time')
  })

  test('the six days before today name the weekday, matching the This week bucket', () => {
    expect(whenShape(at(11), now)).toBe('weekday')
    expect(whenShape(at(6), now)).toBe('weekday')
  })

  test('a week ago and older fall back to the date', () => {
    expect(whenShape(at(5), now)).toBe('date')
    expect(whenShape(new Date(2025, 10, 3).getTime(), now)).toBe('date')
  })

  test('a nonsense timestamp does not throw', () => {
    expect(whenShape(Number.NaN, now)).toBe('date')
  })
})

describe('whenOptions', () => {
  test('each shape asks the formatter for one field only', () => {
    expect(whenOptions('time')).toEqual({ hour: 'numeric', minute: '2-digit' })
    expect(whenOptions('weekday')).toEqual({ weekday: 'long' })
    expect(whenOptions('date')).toEqual({ day: 'numeric', month: 'short' })
  })
})
