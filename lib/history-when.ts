/*
 * How much of a date a history row needs to carry.
 *
 * The list is already cut into Today / Yesterday / This week / Earlier, so the
 * section header says which day it was. What it cannot say is *when* today, and
 * for older rows the day itself is the thing you are trying to place. So:
 *
 *   today      -> the clock time, "9:41 PM"
 *   this week  -> the weekday, "Tuesday"
 *   older      -> the date, "4 Mar"
 *
 * This function only picks the shape; formatting stays in the component, where
 * the locale and time zone are the device's rather than the library's.
 */
export type WhenShape = 'time' | 'weekday' | 'date'

const DAY_MS = 24 * 60 * 60 * 1000

function midnight(value: Date) {
  return new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime()
}

export function whenShape(timestamp: number, now = new Date()): WhenShape {
  if (!Number.isFinite(timestamp)) {
    return 'date'
  }
  const today = midnight(now)
  // A clock that moved backwards leaves entries slightly in the future; they are
  // still "today" and their time is still the useful part.
  if (timestamp >= today) {
    return 'time'
  }
  // Same window the list's "This week" bucket uses: the six days before today.
  if (timestamp >= today - 6 * DAY_MS) {
    return 'weekday'
  }
  return 'date'
}

export function whenOptions(shape: WhenShape): Intl.DateTimeFormatOptions {
  switch (shape) {
    case 'time':
      return { hour: 'numeric', minute: '2-digit' }
    case 'weekday':
      return { weekday: 'long' }
    case 'date':
      return { day: 'numeric', month: 'short' }
  }
}
