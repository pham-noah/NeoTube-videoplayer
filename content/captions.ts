import { buildCaptionCss, captionFontSizeIncrement, type SystemCaptionStyle } from '../lib/captions'
import { noutubeSettingsEvent } from './noutube'
import { nouStorage } from './utils'

let player: any = null

/**
 * setOption persists into YouTube's own caption preferences, so the size the
 * user picked there has to be stashed somewhere that survives a reload —
 * otherwise a later reload would read our override back as the "original".
 */
const savedFontSizeKey = 'nou:caption-font-size'

const readSavedFontSize = () => {
  try {
    const raw = nouStorage.getItem(savedFontSizeKey)
    if (raw == null) {
      return null
    }
    const value = Number(raw)
    return Number.isFinite(value) ? value : null
  } catch {
    return null
  }
}

export const getSystemCaptionStyle = (): SystemCaptionStyle | null =>
  ((window.NouTube?.getSettings?.() as any)?.captionStyle as SystemCaptionStyle) || null

export const getCaptionCss = () => buildCaptionCss(getSystemCaptionStyle())

/**
 * Caption size is the one preference CSS cannot carry: YouTube writes an
 * inline px font-size derived from the player box, so a static override loses
 * on rotation and fullscreen. The player's own captions option survives those
 * relayouts, but it only exists once the captions module has loaded, hence the
 * onApiChange hook in player.ts.
 */
export function applyCaptionFontScale(el?: any) {
  if (el) {
    player = el
  }
  const target = player || document.getElementById('movie_player')
  if (!target || typeof target.setOption !== 'function') {
    return
  }
  // The captions module is loaded lazily; until it is there both getOption and
  // setOption are no-ops, and reading a size back would be meaningless.
  const modules = target.getOptions?.()
  if (!Array.isArray(modules) || !modules.includes('captions')) {
    return
  }

  const style = getSystemCaptionStyle()
  const saved = readSavedFontSize()

  if (!style?.enabled) {
    // Turning the setting off has to give the user's own size back, not
    // YouTube's default.
    if (saved != null) {
      try {
        target.setOption('captions', 'fontSize', saved)
        nouStorage.removeItem(savedFontSizeKey)
      } catch {}
    }
    return
  }

  // Remembering the original size is best-effort: if storage is unavailable the
  // system scale should still take effect for this player.
  if (saved == null) {
    try {
      const current = target.getOption?.('captions', 'fontSize')
      nouStorage.setItem(savedFontSizeKey, String(typeof current === 'number' ? current : 0))
    } catch {}
  }

  try {
    target.setOption('captions', 'fontSize', captionFontSizeIncrement(style.fontScale))
  } catch {}
}

export function installSystemCaptionStyle() {
  // The CSS half rides on the shared injected stylesheet, which already
  // re-renders on this event; only the font size needs its own re-apply.
  window.addEventListener(noutubeSettingsEvent, () => applyCaptionFontScale())
  applyCaptionFontScale()
}

const captionButtonSelector =
  '.ytp-subtitles-button, .ytp-button[aria-label*="ubtitles" i], ytm-captions-button, button[aria-label*="ubtitles" i]'

const targetPlayer = (el?: any) =>
  el || player || (typeof document === 'undefined' ? null : document.getElementById('movie_player'))

const captionsModuleLoaded = (target: any) => {
  const modules = target?.getOptions?.()
  return Array.isArray(modules) && modules.includes('captions')
}

/** The track YouTube is drawing right now, or null while subtitles are off. */
export function activeCaptionTrack(el?: any): { languageCode?: string } | null {
  const target = targetPlayer(el)
  if (!target || typeof target.getOption !== 'function') {
    return null
  }
  try {
    const track = target.getOption('captions', 'track')
    return track && typeof track === 'object' && track.languageCode ? track : null
  } catch {
    return null
  }
}

export function captionsAreOn(el?: any): boolean {
  return activeCaptionTrack(el) !== null
}

/* A manual track beats an auto-generated one when both exist, and the viewer's
 * own language beats whatever YouTube lists first. */
function pickCaptionTrack(list: unknown, language: string) {
  const tracks = Array.isArray(list) ? list.filter((track) => track && typeof track === 'object') : []
  if (!tracks.length) {
    return null
  }
  const base = (language || '').toLowerCase().split('-')[0]
  const spoken = tracks.filter((track) => (track as { kind?: string }).kind !== 'asr')
  const candidates = spoken.length ? spoken : tracks
  return (
    candidates.find(
      (track) => (track as { languageCode?: string }).languageCode?.toLowerCase().split('-')[0] === base,
    ) || candidates[0]
  )
}

/**
 * Subtitles on/off, as a return value rather than a side effect: the panel row
 * draws the switch from it. Returns null when there is no captions API to talk
 * to at all, so the caller can leave the row alone instead of lying about state.
 */
export function toggleCaptions(el?: any): boolean | null {
  const target = targetPlayer(el)
  if (!target) {
    return null
  }

  if (typeof target.getOption === 'function' && captionsModuleLoaded(target)) {
    if (activeCaptionTrack(target)) {
      try {
        target.setOption('captions', 'track', {})
        return false
      } catch {
        return null
      }
    }
    const track = pickCaptionTrack(target.getOption?.('captions', 'tracklist'), document.documentElement.lang)
    if (!track) {
      return null
    }
    try {
      target.setOption('captions', 'track', track)
      return true
    } catch {
      return null
    }
  }

  // The module loads lazily; ask for it and let the player's own control do the
  // work this time, since it is the only thing that knows how to initialise it.
  target.loadModule?.('captions')
  const button = document.querySelector<HTMLButtonElement>(captionButtonSelector)
  if (!button || button.disabled) {
    return null
  }
  button.click()
  return !captionsAreOn(target)
}
