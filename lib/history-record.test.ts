import { describe, expect, test } from 'bun:test'
import { MUSIC_PLAYED_SECONDS, holdsPlayedEntry, isPlayed, isWorthRecording, playedMark } from './history-record'

describe('isWorthRecording', () => {
  test('a music track that never played is not a new history entry', () => {
    expect(isWorthRecording({ home: 'yt-music', current: 0, isNew: true })).toBe(false)
    expect(isWorthRecording({ home: 'yt-music', current: 1.4, isNew: true })).toBe(false)
  })

  test('the music entry appears once the playback has actually run', () => {
    expect(isWorthRecording({ home: 'yt-music', current: MUSIC_PLAYED_SECONDS, isNew: true })).toBe(true)
    expect(isWorthRecording({ home: 'yt-music', current: 61, isNew: true })).toBe(true)
  })

  test('an entry that already exists is always updated', () => {
    // The position advancing is the whole point; gating updates would freeze
    // the row at whatever the first tick said.
    expect(isWorthRecording({ home: 'yt-music', current: 0, isNew: false })).toBe(true)
  })

  test('the video site keeps recording on open', () => {
    expect(isWorthRecording({ home: 'yt', current: 0, isNew: true })).toBe(true)
    expect(isWorthRecording({ home: null, current: 0, isNew: true })).toBe(true)
  })
})

describe('playedMark', () => {
  test('a track longer than the mark uses the mark', () => {
    expect(playedMark(300)).toBe(MUSIC_PLAYED_SECONDS)
    expect(playedMark(undefined)).toBe(MUSIC_PLAYED_SECONDS)
    expect(playedMark(0)).toBe(MUSIC_PLAYED_SECONDS)
  })

  test('a track shorter than the mark is played at half of it', () => {
    expect(playedMark(6)).toBe(3)
    expect(playedMark(8)).toBe(4)
  })

  test('a short track can still be recorded, a long one still needs five seconds', () => {
    // A fixed five second gate would have made a six second track impossible to
    // record at all -- it ends before the mark.
    expect(isWorthRecording({ home: 'yt-music', current: 3, duration: 6, isNew: true })).toBe(true)
    expect(isWorthRecording({ home: 'yt-music', current: 2, duration: 6, isNew: true })).toBe(false)
    expect(isWorthRecording({ home: 'yt-music', current: 3, duration: 300, isNew: true })).toBe(false)
  })
})

describe('isPlayed', () => {
  test('reads a missing or broken position as unplayed', () => {
    expect(isPlayed({ current: 0 })).toBe(false)
    expect(isPlayed({ current: Number.NaN })).toBe(false)
    expect(isPlayed({})).toBe(false)
    expect(isPlayed(null)).toBe(false)
    expect(isPlayed({ current: MUSIC_PLAYED_SECONDS })).toBe(true)
  })

  test('a short track is judged against its own length', () => {
    expect(isPlayed({ current: 3, duration: 6 })).toBe(true)
    expect(isPlayed({ current: 2, duration: 6 })).toBe(false)
    expect(isPlayed({ current: 3, duration: 300 })).toBe(false)
  })
})

describe('holdsPlayedEntry', () => {
  test('a played music row is not walked back by the first tick of a replay', () => {
    expect(holdsPlayedEntry({ current: 120, duration: 300 }, { home: 'yt-music', current: 0.4, duration: 300 })).toBe(
      true,
    )
    expect(holdsPlayedEntry({ current: 120, duration: 300 }, { home: 'yt-music', current: 0 })).toBe(true)
  })

  test('the row is written again once the replay has played', () => {
    expect(holdsPlayedEntry({ current: 120, duration: 300 }, { home: 'yt-music', current: 6, duration: 300 })).toBe(
      false,
    )
    expect(holdsPlayedEntry({ current: 120, duration: 300 }, { home: 'yt-music', current: 121, duration: 300 })).toBe(
      false,
    )
  })

  test('only a row that already played holds its position', () => {
    expect(holdsPlayedEntry({ current: 2, duration: 300 }, { home: 'yt-music', current: 0 })).toBe(false)
    expect(holdsPlayedEntry(null, { home: 'yt-music', current: 0 })).toBe(false)
  })

  test('nothing else is held back', () => {
    // A video row records on open, as it always has.
    expect(holdsPlayedEntry({ current: 400, duration: 600 }, { home: 'yt', current: 0 })).toBe(false)
    // A tick with no position in it is a title or a duration landing: there is
    // nothing to walk back, and the row still needs the field.
    expect(holdsPlayedEntry({ current: 120, duration: 300 }, { home: 'yt-music' })).toBe(false)
  })
})
