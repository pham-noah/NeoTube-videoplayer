/*
 * YouTube and YouTube Music disagree about what belongs in a history list.
 *
 * On the video site an entry is the page you opened: you tap a video, it plays,
 * it is in the list. YouTube Music works the other way round -- its radio and
 * its queue move the player by themselves, so every track that reaches the
 * player reports a position, including the ones nobody listened to. Written as
 * they arrive, the music list fills with tracks that were skipped at zero
 * seconds, and it stops being a history of what you played.
 *
 * The older list only ever held what was played, so music waits for playback
 * to have actually run before a new entry is created. Updating an entry that
 * already exists is allowed: that is how the position advances. The one
 * exception is a music row that has already played being walked back under the
 * mark -- see holdsPlayedEntry.
 */
export const MUSIC_PLAYED_SECONDS = 5

/*
 * The mark is a fixed number of seconds, but not for tracks shorter than one:
 * a three second track can never reach five, so it would be a track that cannot
 * be recorded at all. Half the track is the same idea -- past the point a skip
 * would have left it -- scaled down when the track is shorter than the mark.
 */
export function playedMark(duration?: number | null): number {
  const seconds = Number(duration) || 0
  if (seconds <= 0) {
    return MUSIC_PLAYED_SECONDS
  }
  return Math.min(MUSIC_PLAYED_SECONDS, seconds / 2)
}

export function isPlayed(entry: { current?: number; duration?: number } | null | undefined): boolean {
  return (Number(entry?.current) || 0) >= playedMark(entry?.duration)
}

export function isWorthRecording(input: {
  home: string | null | undefined
  current: number
  duration?: number
  isNew: boolean
}): boolean {
  if (!input.isNew) return true
  if (input.home !== 'yt-music') return true
  return isPlayed({ current: input.current, duration: input.duration })
}

/*
 * A music row that has already played keeps the position that got it into the
 * list until the new play has run as far as the mark.
 *
 * Opening a track writes its first position straight away, and a position
 * under the mark does two things at once: it re-dates the row, so a track that
 * was opened and skipped jumps to the top of a list of what was played, and it
 * drops the row under the mark that the music list filters on
 * (lib/history-filter.ts), so the entry leaves the list while it is playing.
 * Positions the player reports without a current -- a title, a duration -- are
 * still allowed through: there is nothing for them to walk back.
 */
export function holdsPlayedEntry(
  existing: { current?: number; duration?: number } | null | undefined,
  next: { home?: string | null; current?: number | null; duration?: number | null },
): boolean {
  if (!existing || next.current == null || next.home !== 'yt-music') {
    return false
  }
  if (!isPlayed(existing)) {
    return false
  }
  return !isPlayed({ current: Number(next.current) || 0, duration: Number(next.duration) || existing.duration })
}
