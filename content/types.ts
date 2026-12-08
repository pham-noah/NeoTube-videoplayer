import type { ElectronAPI } from '@electron-toolkit/preload'

interface NouTubeI {
  onMessage: (payload: string) => void
  notify: (title: string, author: string, seconds: number, thumbnail: string) => void
  notifyProgress: (playing: boolean, pos: number) => void
  // Added in app 0.6.8; guard before calling so older shells keep working.
  // They take window.NouTubeToken, which only the main frame is given.
  setBrightness?: (token: string, value: number) => void
  getBrightness?: (token: string) => number
  getVolumeSteps?: (token: string) => number
  getVolumeIndex?: (token: string) => number
  setVolumeIndex?: (token: string, index: number) => void
  canAutoResume?: (token: string) => boolean
  setPictureInPictureVideo?: (token: string, width: number, height: number) => void
  // Added in app 0.6.9: the mode the tap is about to need, so the shell can
  // rotate before the page enters fullscreen (see content/player.ts).
  setFullscreenIntent?: (token: string, mode: number) => void
  // The same button, tapped while a session is already up, is the way out. The
  // shell turns the window back at the tap instead of waiting for its own
  // onHideCustomView, which only runs once the page has finished tearing its
  // fullscreen UI down (see content/player.ts).
  setFullscreenExitIntent?: (token: string) => void
}

declare global {
  interface Window {
    _lact: number
    isAndroid: boolean
    NouTubeIOS?: boolean
    NouTubeInitialSettings?: Record<string, unknown>
    NouTubeHideShorts?: boolean
    // False on shells without yt-dlp (iOS); undefined means downloads are fine.
    NouTubeDownloads?: boolean
    NouTubeBlocklist?: import('../lib/blocklist').BlocklistSnapshot
    NouTubeUserStyles?: import('../lib/user-styles').UserStylesSnapshot
    NouTubeI: NouTubeI
    NouTubeToken?: string
    // Real app visibility fed by NouTubeView.onWindowVisibilityChanged; the
    // page itself always reports "visible" (see NouWebView).
    NouTubeBackground?: boolean
    NouTubePip?: boolean
    // Timestamp of the last explicit fullscreen request; see content/player.ts.
    NouTubeFsIntent?: number
    // Shell-side fullscreen session, published by NouTubeView.onShowCustomView
    // and cleared on exit. True from before the page's own transition.
    NouTubeFullscreenActive?: boolean
    NouTube: any
    trustedTypes: any
    electron: ElectronAPI
  }
}
