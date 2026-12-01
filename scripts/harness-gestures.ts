/*
 * A harness entry: only the two modules a player gesture lives in, so a real
 * browser can be pointed at a fake watch page without YouTube's own script. Not
 * part of the build.
 */
import { injectCSS } from '../content/css'
import { overlayHost } from '../content/overlay'
import { installPlayerGestures } from '../content/player-gestures'
import { flashBadge } from '../content/seek'

;(window as any).isAndroid = true
;(window as any).NouTubeToken = 'harness'
;(window as any).NouTubeI = {
  setBrightness: (_token: string, value: number) => {
    ;(window as any).__brightness = value
  },
  getBrightness: () => 0.8,
  getVolumeSteps: () => 15,
  getVolumeIndex: () => (window as any).__volume ?? 4,
  setVolumeIndex: (_token: string, index: number) => {
    ;(window as any).__volume = index
  },
}

injectCSS()
installPlayerGestures()
;(window as any).__flashBadge = flashBadge
;(window as any).__overlayHost = overlayHost
;(window as any).__harnessReady = true
