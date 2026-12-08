import { ui$ } from '@/states/ui'
import { settings$ } from '@/states/settings'
import { isWeb } from '@/lib/utils'
import { getSystemCaptionStyle } from '@/lib/system-captions'
import type { WebviewTag } from 'electron'

export const YOUTUBE_HOSTS = ['m.youtube.com', 'music.youtube.com', 'www.youtube.com', 'youtube.com', 'youtu.be']

export const executeQuietly = (webview: WebviewTag | null, script: string) => {
  try {
    void webview?.executeJavaScript(script).catch?.(() => undefined)
  } catch {}
}

/* WebKit throws on localStorage while the webview is still on about:blank,
 * which must not keep the settings from reaching a page that is already up. */
export const settingsSyncScript = (value: string) =>
  `try { localStorage.setItem('nou:settings', '${value}') } catch {} window.NouTube?.setSettings?.(${value})`

/* Tells the page which half of the split watch view it is, so it can hand over
 * the links the other half owns (see content/split-view.ts). */
export const splitRolePrelude = (enabled: boolean, role: 'browse' | 'player', mini = false) =>
  enabled ? `window.NouTubeRole = ${JSON.stringify(role)};window.NouTubeNativeMini = ${mini};` : ''

/* Hands the page NeoTube's watch state, for the marks drawn on YouTube's own
 * feed (content/feed-marks.ts). Written as JSON rather than code so a video id
 * can never become a statement. */
export const watchMarksScript = (marks: Record<string, { current: number; duration: number }>) =>
  `window.__neotubeApplyWatchMarks && window.__neotubeApplyWatchMarks(${JSON.stringify(marks)})`

/* When the sleep timer will pause. The page walks the player's volume down over
 * the last twenty seconds before it (content/sleep-fade.ts); the deadline itself
 * stays in Kotlin, which is what actually stops the playback. */
export const sleepTimerScript = (endsAtMs: number | null) =>
  `window.NouTube?.setSleepTimerEndsAt?.(${endsAtMs == null ? 'null' : Math.round(endsAtMs)})`

export const getContentSettingsSnapshot = () => {
  const {
    sponsorBlock,
    blockAds,
    playbackRate,
    playbackQuality,
    disableAutoplay,
    miniPlayer,
    pictureInPicture,
    showDislikes,
    showOriginalVideoTitle,
    doubleTapToToggleHeader,
    translateComments,
    translationTargetLanguage,
    replaceWatchNavigation,
    useSystemCaptionStyle,
    playerGestures,
    gestureFullscreenSwipe,
    gestureScrub,
    gestureDoubleTapSeek,
    gestureEdgeLevels,
    gestureHoldSpeed,
    gestureHints,
    gestureHintsResetAt,
    watchChapters,
    hideYTMusic,
  } = settings$.get()
  return {
    sponsorBlock,
    blockAds,
    playbackRate,
    playbackQuality,
    disableAutoplay,
    miniPlayer,
    pictureInPicture,
    showDislikes,
    showOriginalVideoTitle,
    doubleTapToToggleHeader,
    translateComments: !isWeb && translateComments && Boolean(translationTargetLanguage),
    replaceWatchNavigation,
    captionStyle: useSystemCaptionStyle ? getSystemCaptionStyle() : null,
    // The page decides per touch whether to act, so these travel with every
    // settings push and a switch applies to the player that is already open.
    playerGestures,
    gestureFullscreenSwipe,
    gestureScrub,
    gestureDoubleTapSeek,
    gestureEdgeLevels,
    gestureHoldSpeed,
    gestureHints,
    gestureHintsResetAt,
    watchChapters,
    // content/no-yt-music.ts reads it from here: a music link clicked inside a
    // page never passes through the app's own navigation.
    hideYTMusic,
  }
}

export const onScroll = ({
  dy,
  y,
  autoHideHeader,
  hideToolbarWhenScrolled,
}: {
  dy?: number
  y?: number
  autoHideHeader: boolean
  hideToolbarWhenScrolled: boolean
}) => {
  if (hideToolbarWhenScrolled && typeof y === 'number') {
    ui$.headerShown.set(y <= 0)
    return
  }

  if (!autoHideHeader || typeof dy !== 'number') {
    return
  }

  const headerHeight = ui$.headerHeight.get()
  const headerShown = ui$.headerShown.get()
  if (Math.abs(dy) <= headerHeight / 2) {
    return
  }
  if (dy < 0 && headerShown) {
    ui$.headerShown.set(false)
  } else if (dy > 0 && !headerShown) {
    ui$.headerShown.set(true)
  }
}

let restored = false

export const markRestored = () => {
  restored = true
}

export const hasRestored = () => restored

export function restoreLastPlaying(webview: any) {
  if (webview && settings$.restoreOnStart.get() && !restored) {
    restored = true
    webview.executeJavaScript('window.NouTube.restoreLastPlaying()')
  }
}
