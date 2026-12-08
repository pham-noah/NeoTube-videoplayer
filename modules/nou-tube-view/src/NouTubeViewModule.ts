import { NativeModule, requireNativeModule } from 'expo'

declare class NouTubeViewModule extends NativeModule {
  executeJavaScript(script: string): Promise<string>
  executeJavaScriptAsync(script: string): Promise<string>
  /* `startScript` runs as this one document starts, ahead of scriptOnStart.
   * Android only. */
  loadUrl(url: string, startScript?: string): void
  goBack(): Promise<void>
  /* Point the media notification and the system media controls at this view.
   * Only meaningful with more than one view alive (see lib/split-view.ts). */
  claimMediaSession(): Promise<void>
  fetchFeed(url: string): Promise<{ ok: boolean; status: number; statusText: string; body: string }>
  setSettings(settings: {
    proxyEnabled?: boolean
    proxyType?: 'http' | 'socks'
    proxyHost?: string
    proxyPort?: string
    proxyUsername?: string
    proxyPassword?: string
    showMediaNotificationPrevButton?: boolean
    showMediaNotificationNextButton?: boolean
    showMediaNotificationRewindButton?: boolean
    showMediaNotificationForwardButton?: boolean
    showMediaNotificationSpeedButton?: boolean
    showMediaNotificationCloseButton?: boolean
    playbackRate?: number
    blockAds?: boolean
    forceLandscape?: boolean
    discordPresence?: boolean
  }): void
  /* Emit a scroll event per gesture frame. Off by default: only the header
   * auto-hide features consume it, and it costs a bridge message every frame.
   * Its own function, not setSettings -- that takes a record with defaults, so a
   * partial call would reset every other field. */
  setScrollTracking(enabled: boolean): void
  extractTakeoutCsvFiles(uri: string): Promise<Array<{ name: string; uri: string }>>
  setSleepTimer(durationMs: number): Promise<void>
  clearSleepTimer(): Promise<void>
  getSleepTimerRemainingMs(): Promise<number | null>
  listFormats(
    url: string,
    useCookies: boolean,
  ): Promise<{ title: string; formats: Array<{ formatId: string; label: string; description: string }> }>
  downloadVideo(
    url: string,
    formatId: string,
    outputDir: string,
    useCookies: boolean,
    downloadId: string,
  ): Promise<void>
  /* Kills a running download by the id it was started with. False when that id
   * is not running any more. */
  cancelDownload(downloadId: string): Promise<boolean>
  getDownloadsPath(): Promise<string>
  /* Self-update: the download happens in JS (lib/update-install.ts); these three
   * hand the finished file to Android's package installer. */
  canInstallApk(): boolean
  openInstallSettings(): void
  /* False when this app is not yet an allowed install source. */
  installApk(path: string): Promise<boolean>
  updateYtDlp(): Promise<void>
  setLocaleStrings(strings: Record<string, string>): void
  getSystemCaptionStyle(): {
    enabled: boolean
    fontScale: number
    locale?: string | null
    foregroundColor?: number | null
    backgroundColor?: number | null
    windowColor?: number | null
    edgeType?: number | null
    edgeColor?: number | null
  }
  isSystemDesktopMode(): boolean
  translateText(text: string, targetLanguage: string): Promise<{ text: string; sourceLanguage?: string }>
  getTranslationSupportedLanguages(): string[]
  /* Opens the Discord login and resolves once it is closed. */
  discordLogin(): Promise<{ loggedIn: boolean }>
  /* Hard portrait lock; only an explicit fullscreen request rotates. */
  setPortraitLock(locked: boolean): void
  discordLogout(): void
  getDiscordStatus(): { loggedIn: boolean }
  /* Android only: notifications without expo-notifications, which the F-Droid
   * build lacks. A tap emits `feedNotificationOpened`. */
  areNotificationsEnabled?(): boolean
  requestNotificationPermission?(): Promise<boolean>
  postNotification?(channelId: string, channelName: string, id: number, title: string, body: string): boolean
  takeFeedNotificationLaunch?(): boolean
}

export default requireNativeModule<NouTubeViewModule>('NouTubeView')
