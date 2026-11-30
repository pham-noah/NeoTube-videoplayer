export type ProgressFields = {
  progressLine: string
  progress: number
}

/**
 * One write per progress line.
 *
 * A yt-dlp line arrives several times a second. Writing `progressLine` and `progress` as two
 * separate sets notified the row twice for the same line — two renders showing half of it each
 * time — and rewriting a value that had not changed re-rendered for nothing.
 */
export function progressWrite(
  current: { progressLine?: string; progress?: number },
  payload: { line?: string; progress?: number },
): Partial<ProgressFields> | null {
  const next: Partial<ProgressFields> = {}
  if (payload.line && payload.line !== current.progressLine) next.progressLine = payload.line
  if (typeof payload.progress === 'number' && payload.progress !== current.progress) {
    next.progress = payload.progress
  }
  return Object.keys(next).length > 0 ? next : null
}
