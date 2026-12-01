import { describe, expect, it } from 'bun:test'
import { clampSeek, parseChapters, parseClock, scrubTarget } from './seek'

describe('clampSeek', () => {
  it('steps backwards and forwards inside the clip', () => {
    expect(clampSeek(40, -10, 190)).toEqual({ from: 40, to: 30, moved: -10 })
    expect(clampSeek(40, 10, 190)).toEqual({ from: 40, to: 50, moved: 10 })
  })

  it('stops at the ends instead of wrapping', () => {
    expect(clampSeek(3, -10, 190)).toEqual({ from: 3, to: 0, moved: -3 })
    expect(clampSeek(185, 10, 190)).toEqual({ from: 185, to: 190, moved: 5 })
  })

  it('survives a player that has not reported a duration', () => {
    expect(clampSeek(40, 10, NaN)).toEqual({ from: 40, to: 50, moved: 10 })
    expect(Number.isFinite(clampSeek(40, 10, 0).to)).toBe(true)
  })

  it('treats a missing current time as the start', () => {
    expect(clampSeek(NaN, 10, 190).to).toBe(10)
  })
})

describe('parseClock', () => {
  it('reads minutes and seconds, and hours when the author writes them', () => {
    expect(parseClock('1:04')).toBe(64)
    expect(parseClock('1:02:10')).toBe(3730)
    expect(parseClock('0:12')).toBe(12)
  })
})

describe('parseChapters', () => {
  it('takes the label from the words after the stamp', () => {
    expect(parseChapters('0:12 Intro\n1:04 The meadow\n2:20 Bunny wakes')).toEqual([
      { seconds: 12, clock: '0:12', label: 'Intro' },
      { seconds: 64, clock: '1:04', label: 'The meadow' },
      { seconds: 140, clock: '2:20', label: 'Bunny wakes' },
    ])
  })

  it('copes with punctuation, several stamps on a line and prose', () => {
    const chapters = parseChapters(
      'Big Buck Bunny.\n\n- 0:00 — Cold open\n1:04 - Meadow 2:20 Bunny wakes\n3:48 Credits',
    )
    expect(chapters.map((chapter) => chapter.label)).toEqual(['Cold open', 'Meadow', 'Bunny wakes', 'Credits'])
    expect(chapters.map((chapter) => chapter.seconds)).toEqual([0, 64, 140, 228])
  })

  it('keeps the clock the author wrote, including hours', () => {
    expect(parseChapters('1:02:10 Credits')[0]).toEqual({ seconds: 3730, clock: '1:02:10', label: 'Credits' })
  })

  it('repeats a stamp only once, in the order written', () => {
    expect(parseChapters('2:00 B\n0:30 A\n2:00 B again').map((chapter) => chapter.label)).toEqual(['B', 'A'])
  })

  it('returns nothing for a description without a single stamp', () => {
    expect(parseChapters('A short film about a rabbit. No chapters here.')).toEqual([])
    expect(parseChapters('')).toEqual([])
  })

  it('stops at the limit', () => {
    const text = Array.from({ length: 20 }, (_, index) => `${index}:00 Part ${index}`).join('\n') // cspell:disable-line
    expect(parseChapters(text, 3)).toHaveLength(3)
  })
})

describe('scrubTarget', () => {
  it('maps a fraction of the screen onto a fraction of the span', () => {
    // Half a screen across a 10-minute clip is 60 s of the 120 s cap.
    expect(scrubTarget(60, 200, 400, 600)).toEqual({ from: 60, to: 120, moved: 60 })
  })

  it('scales the span down for a short clip instead of the cap', () => {
    // A 100 s clip can only offer 50 s of travel each way, so a full screen is it.
    expect(scrubTarget(10, 400, 400, 100)).toEqual({ from: 10, to: 60, moved: 50 })
  })

  it('never leaves the clip however far the finger travels', () => {
    expect(scrubTarget(590, 4000, 400, 600).to).toBe(600)
    expect(scrubTarget(5, -4000, 400, 600).to).toBe(0)
  })

  it('falls back to the cap when the duration is not known yet', () => {
    expect(scrubTarget(0, 400, 400, Number.NaN).moved).toBe(120)
  })
})
