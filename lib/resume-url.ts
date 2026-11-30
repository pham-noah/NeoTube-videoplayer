/*
 * The two url edits that build and unbuild a resume link.
 *
 * They live apart from last-playing and watch-progress because both need them
 * for different reasons -- one builds a link to the last video, the other
 * decides whether a link should carry a position at all -- and a single module
 * importing the other both ways would be a cycle.
 */

export function withResumeTime(url: string, current: number) {
  try {
    const next = new URL(url)
    next.searchParams.set('t', `${Math.floor(current)}s`)
    return next.href
  } catch {
    return url
  }
}

export function withoutResumeTime(url: string) {
  try {
    const next = new URL(url)
    next.searchParams.delete('t')
    return next.href
  } catch {
    return url
  }
}
