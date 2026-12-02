import { Easing } from 'react-native'

/*
 * One set of durations and curves for the whole app.
 *
 * Before this file there were three: the switch moved in 180 ms on a
 * (0.32, 0.72, 0, 1) bezier, the sheet in 190 ms on out-cubic, and the page
 * swap in 180 ms on another curve again. They were close enough to look like a
 * mistake rather than a decision -- a tap made a switch snap while a sheet
 * glided. Anything that moves now picks a name from here, so a change to the
 * feel of the app is a change to one file.
 *
 * `tap` is short enough to be felt rather than watched; `base` is what a
 * surface needs to say where it came from; `settle` is for a value that is
 * chasing a stream of numbers (a download) and must never look like it is
 * lagging behind them.
 */
export const MS = {
  tap: 90,
  quick: 140,
  base: 190,
  settle: 260,
} as const

export const EASE = {
  // Decelerating: fast at the start, quiet at the end. Right for anything the
  // user already decided on.
  out: Easing.out(Easing.cubic),
  // The switch curve. Slight overshoot-free ease-in-out that reads as a spring
  // without being one.
  standard: Easing.bezier(0.32, 0.72, 0, 1),
} as const
