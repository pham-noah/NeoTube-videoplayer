/*
 * Brightness and media volume sit behind the Android bridge, and two very
 * different callers now move them: the panel's sliders, and the edge swipes in
 * fullscreen. The gamma curve, the storage key and the "hand brightness back to
 * Android at 100" rule are easy to get subtly different in a second copy, so
 * they live here once and both paths go through them.
 *
 * Every entry point takes the window it should talk to. The page passes nothing
 * and gets its own window; the gesture tests pass a synthetic one, which is the
 * difference between testing the maths and testing the phone.
 */
export const brightnessKey = 'nou:brightness'

/* Read on demand rather than through content/utils, which touches window as it
 * loads: this module has to be importable in a DOM-less unit test. */
const memory = new Map<string, string>()
const storage = {
  get(key: string) {
    try {
      return globalThis.localStorage?.getItem(key) ?? memory.get(key) ?? null
    } catch {
      return memory.get(key) ?? null
    }
  },
  set(key: string, value: string) {
    try {
      globalThis.localStorage?.setItem(key, value)
    } catch {
      memory.set(key, value)
    }
  },
}

const pageWindow = (win?: Window) => win ?? (typeof window == 'undefined' ? undefined : window)

const bridgeToken = (win?: Window) => pageWindow(win)?.NouTubeToken || ''

export const hasNativeBrightness = (win?: Window) => typeof pageWindow(win)?.NouTubeI?.setBrightness == 'function'

export const hasNativeVolume = (win?: Window) => typeof pageWindow(win)?.NouTubeI?.setVolumeIndex == 'function'

const getSavedBrightness = () => {
  const saved = Number(storage.get(brightnessKey))
  return Number.isFinite(saved) && saved > 0 && saved <= 100 ? saved : undefined
}

// Android's brightness slider is gamma-encoded (the HLG curve in the platform's
// BrightnessUtils), but the window override takes the linear value, so 50% on
// the system slider is only ~0.07 linear. Convert both ways so our slider and
// the swipe travel the same perceptual scale the system one does.
const gammaA = 0.17883277
const gammaB = 0.28466892
const gammaC = 0.55991073

export function gammaToLinear(gamma: number) {
  const value = gamma <= 0.5 ? (gamma / 0.5) ** 2 : Math.exp((gamma - gammaC) / gammaA) + gammaB
  return Math.min(Math.max(value / 12, 0), 1)
}

export function linearToGamma(linear: number) {
  const value = Math.min(Math.max(linear, 0), 1) * 12
  const gamma = value <= 1 ? 0.5 * Math.sqrt(value) : gammaA * Math.log(value - gammaB) + gammaC
  return Math.min(Math.max(gamma, 0), 1)
}

// Without a saved value the slider has to start where the screen actually is,
// not at full, so fall back to what the window reports.
export function getCurrentBrightness(win?: Window) {
  const saved = getSavedBrightness()
  if (saved !== undefined) {
    return saved
  }
  const native = pageWindow(win)?.NouTubeI?.getBrightness?.(bridgeToken(win))
  return typeof native == 'number' && native > 0 ? Math.round(linearToGamma(native) * 100) : 100
}

export function applyBrightness(percent: number, win?: Window) {
  // The native side takes 0..1. The top of the scale is full brightness, not -1:
  // -1 hands the window back to Android's own setting, so a drag that reached the
  // top used to snap the screen to whatever the system had -- on a phone set to
  // 30% that is the drag ending at its dimmest. Handing back is resetBrightness,
  // which is what the panel's reset does.
  pageWindow(win)?.NouTubeI?.setBrightness?.(bridgeToken(win), gammaToLinear(Math.min(percent, 100) / 100))
}

export function setBrightness(percent: number, win?: Window) {
  const value = Math.min(Math.max(Math.round(percent), 1), 100)
  storage.set(brightnessKey, String(value))
  applyBrightness(value, win)
  return value
}

export function applySavedBrightness(win?: Window) {
  const saved = getSavedBrightness()
  if (saved !== undefined) {
    applyBrightness(saved, win)
  }
}

export function resetBrightness(win?: Window) {
  pageWindow(win)?.NouTubeI?.setBrightness?.(bridgeToken(win), -1)
}

// Android WebView ignores writes to the media element's volume, so the system
// media stream is driven instead. That stream is stepped (typically 15 notches),
// so everything below counts in step indices, not percent.
export function getVolumeSteps(win?: Window) {
  const steps = pageWindow(win)?.NouTubeI?.getVolumeSteps?.(bridgeToken(win))
  return typeof steps == 'number' && steps > 0 ? steps : 0
}

export function getVolumeIndex(win?: Window) {
  const index = pageWindow(win)?.NouTubeI?.getVolumeIndex?.(bridgeToken(win))
  return typeof index == 'number' && Number.isFinite(index) ? index : 0
}

export function setVolumeIndex(index: number, win?: Window) {
  pageWindow(win)?.NouTubeI?.setVolumeIndex?.(bridgeToken(win), Math.max(0, Math.round(index)))
}

/* What a gesture needs from a level: where it is, how far it may go, how to say
 * its value, and how to move it. Absent when the platform cannot do it at all,
 * which is what keeps the swipe off iOS and the desktop build. */
export interface LevelControl {
  readonly icon: string
  readonly min: number
  readonly max: number
  readonly value: number
  label(value: number): string
  /* Live only, called on every step of a drag: this is on the finger's path, so
   * it must not touch storage or anything else that blocks. */
  set(value: number): void
  /* Called once when the drag ends, for a level whose position has to be kept. */
  persist?(value: number): void
}

export function getLevelControl(kind: 'brightness' | 'volume', win?: Window): LevelControl | undefined {
  if (kind === 'brightness') {
    if (!hasNativeBrightness(win)) {
      return undefined
    }
    return {
      icon: '☀',
      min: 1,
      max: 100,
      get value() {
        return getCurrentBrightness(win)
      },
      label: (value) => `${Math.round(value)}%`,
      // applyBrightness, not setBrightness: the latter also writes localStorage,
      // and a synchronous disk write per finger move is felt as the drag lagging
      // a beat behind the thumb. The drag persists once, on release.
      set: (value) => {
        applyBrightness(value, win)
      },
      persist: (value) => {
        setBrightness(value, win)
      },
    }
  }
  const steps = hasNativeVolume(win) ? getVolumeSteps(win) : 0
  if (!steps) {
    return undefined
  }
  return {
    icon: '🔊',
    min: 0,
    max: steps,
    get value() {
      return Math.min(getVolumeIndex(win), steps)
    },
    label: (value) => `${Math.round((value / steps) * 100)}%`,
    set: (value) => setVolumeIndex(value, win),
  }
}
