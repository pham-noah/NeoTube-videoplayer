/*
 * The sleep timer pauses at its deadline, and a pause is instant: the sound stops
 * between one word and the next, which at 2 a.m. reads as the app crashing rather
 * than as a bedtime. Kotlin owns the deadline and the pause; this owns the last
 * twenty seconds before it, walking the player's own volume down so the pause
 * lands on silence the listener already heard coming.
 *
 * Nothing here can move the deadline -- only soften the landing.
 */

/* The ramp. Long enough to be noticed as a fade, short enough to end inside the
 * last thing said rather than between sentences. */
export const SLEEP_FADE_MS = 20_000
const STEP_MS = 50

type Video = { volume: number; muted?: boolean; paused?: boolean }

export type SleepFadeTimers = {
  now: () => number
  setTimeout: (fn: () => void, ms: number) => unknown
  clearTimeout: (handle: unknown) => void
  setInterval: (fn: () => void, ms: number) => unknown
  clearInterval: (handle: unknown) => void
}

export const defaultSleepFadeTimers: SleepFadeTimers = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (handle) => clearInterval(handle as ReturnType<typeof setInterval>),
}

export type SleepFade = {
  /* Starts, moves or cancels the ramp. `null` cancels and hands the volume back. */
  apply: (endsAtMs: number | null) => void
  /* Playback restarted: the fade is spent, so the volume it borrowed comes back. */
  resume: () => void
  /* The volume the ramp is holding before the fade begins, for tests and for the restore. */
  baseline: () => number | null
}

export function createSleepFade(
  getVideo: () => Video | null,
  timers: SleepFadeTimers = defaultSleepFadeTimers,
): SleepFade {
  let deadline: number | null = null
  let startHandle: unknown = null
  let stepHandle: unknown = null
  let baseline: number | null = null
  let faded = false

  const stopStepping = () => {
    if (stepHandle != null) {
      timers.clearInterval(stepHandle)
      stepHandle = null
    }
  }

  const cancelStart = () => {
    if (startHandle != null) {
      timers.clearTimeout(startHandle)
      startHandle = null
    }
  }

  /* Puts back the volume the ramp took, unless the video is the one that is gone. */
  const restore = () => {
    const video = getVideo()
    if (video && baseline != null && faded) {
      video.volume = baseline
    }
    faded = false
    baseline = null
  }

  const begin = () => {
    startHandle = null
    const video = getVideo()
    // Nothing playing is nothing to fade out: the pause will find silence
    // already, and a video that starts again after the deadline is the next
    // session's problem, not this one's.
    if (!video || video.muted) {
      return
    }
    baseline = video.volume
    faded = true
    const total = deadline == null ? SLEEP_FADE_MS : Math.max(0, deadline - timers.now())
    const span = Math.min(SLEEP_FADE_MS, total) || SLEEP_FADE_MS
    let elapsed = 0
    stepHandle = timers.setInterval(() => {
      const target = getVideo()
      if (!target || baseline == null) {
        stopStepping()
        return
      }
      elapsed += STEP_MS
      const left = Math.max(0, 1 - elapsed / span)
      target.volume = baseline * left
      if (left === 0) {
        stopStepping()
      }
    }, STEP_MS)
  }

  const apply = (endsAtMs: number | null) => {
    cancelStart()
    stopStepping()
    restore()
    deadline = endsAtMs != null && endsAtMs > timers.now() ? endsAtMs : null
    if (deadline == null) {
      return
    }
    const delay = deadline - timers.now() - SLEEP_FADE_MS
    // Inside the ramp already (a timer set to one minute, or set while a
    // shorter one ran): fade over what is left rather than skip it.
    if (delay <= 0) {
      begin()
      return
    }
    startHandle = timers.setTimeout(begin, delay)
  }

  return { apply, resume: restore, baseline: () => baseline }
}

type SleepWindow = Window & {
  NouTube?: Record<string, unknown>
  NouTubeSleepEndsAt?: number | null
}

/*
 * Called once per document. The deadline may already be running when the page
 * loads -- restarting the app mid-timer, or the player reloading into another
 * video -- so it is read from the prelude as well as pushed later.
 */
export function installSleepFade(win: SleepWindow = window as SleepWindow, doc: Document = window.document) {
  const fade = createSleepFade(() => (doc.querySelector('video') as Video | null) ?? null)

  win.NouTube = win.NouTube ?? {}
  ;(win.NouTube as Record<string, unknown>).setSleepTimerEndsAt = (endsAtMs: number | null) => {
    win.NouTubeSleepEndsAt = endsAtMs
    fade.apply(endsAtMs)
  }

  // The native pause leaves the video at the volume the ramp reached. A play
  // after that -- the next evening, or the same night after a rewatch -- has to
  // start at the level the person chose, not at nothing.
  doc.addEventListener('play', () => fade.resume(), true)

  fade.apply(win.NouTubeSleepEndsAt ?? null)
  return fade
}
