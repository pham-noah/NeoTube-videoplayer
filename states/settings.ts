import { observable } from '@legendapp/state'
import { syncObservable } from '@legendapp/state/sync'
import { SETTINGS_DEFAULTS } from '@/lib/settings-defaults'
import { ObservablePersistMMKV } from '@legendapp/state/persist-plugins/mmkv'
import { normalizeAccent, type Accent } from '@/lib/accent'
import { normalizeI18nLanguage, type SupportedI18nLanguage } from '@/lib/i18n'
import type { DownloadPreset } from '@/lib/download-format'
import type { LibrarySort } from '@/lib/library-sort'
import {
  defaultToolbarButtonOrder,
  sanitizeToolbarButtonOrder,
  sanitizeToolbarMenuButtons,
  type MenuToolbarButtonId,
  type ToolbarButtonId,
} from '@/lib/toolbar-buttons'

export interface SettingsSnapshot {
  language: SupportedI18nLanguage | null
  home: 'yt' | 'yt-music'
  /* The fork's own default: one site, not two. Off means music.youtube.com is
   * never opened -- links to it are rewritten onto the video site. */
  hideYTMusic: boolean

  autoHideHeader: boolean
  autoHideSidebar: boolean
  doubleTapToToggleHeader: boolean
  translateComments: boolean
  translationTargetLanguage: string | null
  hideToolbarWhenScrolled: boolean
  headerPosition: 'top' | 'bottom'
  feedsEnabled: boolean
  /* Opt-in: the About page asks GitHub about releases when it is opened. */
  checkUpdates: boolean
  feedNotificationsEnabled: boolean
  // Community posts are scraped from each channel's Posts tab, so they are opt-in.
  feedPosts: boolean
  hideShorts: boolean
  hideShortsInNavbar: boolean
  hideMixPlaylist: boolean
  /* The "continue watching" shelf above a feed that has videos, not only above an empty one. */
  shelfOnFeed: boolean
  keepHistory: boolean
  replaceWatchNavigation: boolean
  forceLandscape: boolean
  miniPlayer: boolean
  // Where the mini player was last dropped, as fractions of the room it can
  // move in, so it lands in the same spot after a rotation or resize.
  miniPlayerPosition: { x: number; y: number }
  pictureInPicture: boolean
  preferH264: boolean
  clickbaitThumbnail: 'default' | 'hq1' | 'hq2' | 'hq3'
  playbackRate: number
  playbackQuality: string
  disableAutoplay: boolean
  restoreOnStart: boolean
  pullToRefreshEnabled: boolean
  sponsorBlock: boolean
  blockAds: boolean
  discordPresence: boolean
  showDislikes: boolean
  showOriginalVideoTitle: boolean
  useSystemCaptionStyle: boolean
  // The watch page's player gestures, the two cards that teach them, and the
  // chapter row in the fullscreen panel. The page reads these on every touch or
  // render rather than at install, so a switch applies without a reload.
  playerGestures: boolean
  gestureFullscreenSwipe: boolean
  gestureScrub: boolean
  gestureDoubleTapSeek: boolean
  gestureEdgeLevels: boolean
  gestureHoldSpeed: boolean
  gestureHints: boolean
  /* A counter the hints card compares with its own, so "show the hints again" can
   * clear a tally that lives inside each webview. Not a preference: it is left out
   * of SETTINGS_DEFAULTS so it never shows up as a changed setting. */
  gestureHintsResetAt: number
  watchChapters: boolean
  showBackButtonInHeader: boolean
  showForwardButtonInHeader: boolean
  showHomeButtonInHeader: boolean
  showHistoryButtonInHeader: boolean
  showReloadButtonInHeader: boolean
  showPlaybackSpeedControl: boolean
  showPlaybackQualityControl: boolean
  showSleepTimerButtonInHeader: boolean
  showLibraryButtonInHeader: boolean
  showStarButtonInHeader: boolean
  showQueueButtonInHeader: boolean
  showScriptsButtonInHeader: boolean
  // Order of the leading toolbar buttons (Android), and the ⋮ menu entries shown there.
  toolbarButtonOrder: ToolbarButtonId[]
  toolbarMenuButtons: MenuToolbarButtonId[]
  showMediaNotificationPrevButton: boolean
  showMediaNotificationNextButton: boolean
  showMediaNotificationRewindButton: boolean
  showMediaNotificationForwardButton: boolean
  showMediaNotificationSpeedButton: boolean
  showMediaNotificationCloseButton: boolean
  userAgent: string
  desktopMode: boolean
  desktopModeYT: boolean
  defaultZoom: number
  // The Library remembers how you were looking at it: a sort order and the
  // folder you had open survive closing the sheet and restarting the app.
  librarySort: LibrarySort
  libraryFolderId: string | null
  theme: null | 'dark' | 'light'
  dynamicColor: boolean
  accent: Accent
  glassTheme: boolean
  reduceEffects: boolean
  proxyEnabled: boolean
  proxyType: 'http' | 'socks'
  proxyHost: string
  proxyPort: string
}

interface Store extends SettingsSnapshot {
  // Persisted shape version, bumped by migrateSettings. Not part of the snapshot
  // that sync and backups carry: it describes what this install has already
  // migrated, not a preference.
  settingsVersion: number
  // Credentials stay on this device; snapshots used by sync/backups omit them.
  proxyUsername: string
  proxyPassword: string
  downloadPath: string
  downloadUseCookies: boolean
  downloadPresets: DownloadPreset[]
  lastYtDlpUpdate: number
  setLanguage: (language: SupportedI18nLanguage | null) => void
  isYTMusic: () => boolean
}

const clampFraction = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback

/* Earlier versions only snapped to corners; carry that choice over. */
const getMiniPlayerPosition = (value: Partial<Store> | undefined): SettingsSnapshot['miniPlayerPosition'] => {
  const corner = (value as { miniPlayerCorner?: unknown } | undefined)?.miniPlayerCorner
  const fallback = {
    x: typeof corner === 'string' && corner.endsWith('left') ? 0 : 1,
    y: typeof corner === 'string' && corner.startsWith('top') ? 0 : 1,
  }
  const position = value?.miniPlayerPosition
  return {
    x: clampFraction(position?.x, fallback.x),
    y: clampFraction(position?.y, fallback.y),
  }
}

export const SETTINGS_VERSION = 1

/*
 * `showHistoryButtonInHeader` was rendered unconditionally, so the toggle never
 * changed anything and every install kept whatever it was set to -- false, the
 * default, for nearly all of them. Now that the header honours the setting, a
 * stored false would take the only History entry point off the toolbar on
 * upgrade, so each install is carried over to "on" exactly once.
 */
// What an install may have on disk: any subset of the preferences, plus the
// shape version the migration reads.
export type PersistedSettings = Partial<SettingsSnapshot> & { settingsVersion?: number }

export const migrateSettings = <T extends PersistedSettings | undefined>(data: T) => {
  if (!data) {
    return data
  }
  if ((data.settingsVersion ?? 0) < SETTINGS_VERSION) {
    if (!data.showHistoryButtonInHeader) {
      data.showHistoryButtonInHeader = true
    }
    data.settingsVersion = SETTINGS_VERSION
  }
  return data
}

export const normalizeSettings = <T extends Partial<SettingsSnapshot> | undefined>(data: T) => {
  if (!data) {
    return data
  }
  data.language = normalizeI18nLanguage(data.language)
  if (typeof data.forceLandscape !== 'boolean') {
    data.forceLandscape = false
  }
  // The fork ships with one site, not two. A stored snapshot from before the
  // switch existed has no key at all, so only an explicit false keeps music.
  if (typeof data.hideYTMusic !== 'boolean') {
    data.hideYTMusic = true
  }
  // The music home is remembered through the switch, but it cannot be the home
  // of a site that is not opened: with music off it falls back to the video one.
  if (data.home === 'yt-music' && data.hideYTMusic) {
    data.home = 'yt'
  }
  if (data.headerPosition !== 'bottom') {
    data.headerPosition = 'top'
  }
  if (typeof data.showHomeButtonInHeader !== 'boolean') {
    data.showHomeButtonInHeader = false
  }
  if (typeof data.showHistoryButtonInHeader !== 'boolean') {
    data.showHistoryButtonInHeader = true
  }
  if (typeof data.showBackButtonInHeader !== 'boolean') {
    data.showBackButtonInHeader = false
  }
  if (typeof data.showForwardButtonInHeader !== 'boolean') {
    data.showForwardButtonInHeader = false
  }
  if (typeof data.showReloadButtonInHeader !== 'boolean') {
    data.showReloadButtonInHeader = false
  }
  if (typeof data.playbackQuality !== 'string') {
    data.playbackQuality = 'auto'
  }
  if (typeof data.disableAutoplay !== 'boolean') {
    data.disableAutoplay = false
  }
  if (typeof data.showPlaybackQualityControl !== 'boolean') {
    data.showPlaybackQualityControl = false
  }
  if (typeof data.showSleepTimerButtonInHeader !== 'boolean') {
    data.showSleepTimerButtonInHeader = false
  }
  if (typeof data.showLibraryButtonInHeader !== 'boolean') {
    data.showLibraryButtonInHeader = true
  }
  if (typeof data.showStarButtonInHeader !== 'boolean') {
    data.showStarButtonInHeader = true
  }
  if (typeof data.showQueueButtonInHeader !== 'boolean') {
    data.showQueueButtonInHeader = true
  }
  if (typeof data.showScriptsButtonInHeader !== 'boolean') {
    data.showScriptsButtonInHeader = true
  }
  data.toolbarButtonOrder = sanitizeToolbarButtonOrder(data.toolbarButtonOrder)
  data.toolbarMenuButtons = sanitizeToolbarMenuButtons(data.toolbarMenuButtons)
  if (typeof data.showMediaNotificationPrevButton !== 'boolean') {
    data.showMediaNotificationPrevButton = true
  }
  if (typeof data.showMediaNotificationNextButton !== 'boolean') {
    data.showMediaNotificationNextButton = true
  }
  if (typeof data.showMediaNotificationRewindButton !== 'boolean') {
    data.showMediaNotificationRewindButton = true
  }
  if (typeof data.showMediaNotificationForwardButton !== 'boolean') {
    data.showMediaNotificationForwardButton = true
  }
  if (typeof data.showMediaNotificationSpeedButton !== 'boolean') {
    data.showMediaNotificationSpeedButton = false
  }
  if (typeof data.showMediaNotificationCloseButton !== 'boolean') {
    data.showMediaNotificationCloseButton = false
  }
  if (typeof data.blockAds !== 'boolean') {
    data.blockAds = true
  }
  if (typeof data.discordPresence !== 'boolean') {
    data.discordPresence = false
  }
  if (typeof data.showDislikes !== 'boolean') {
    data.showDislikes = false
  }
  if (typeof data.showOriginalVideoTitle !== 'boolean') {
    data.showOriginalVideoTitle = false
  }
  if (typeof data.useSystemCaptionStyle !== 'boolean') {
    data.useSystemCaptionStyle = false
  }
  if (typeof data.autoHideSidebar !== 'boolean') {
    data.autoHideSidebar = false
  }
  if (typeof data.doubleTapToToggleHeader !== 'boolean') {
    data.doubleTapToToggleHeader = false
  }
  if (typeof data.translateComments !== 'boolean') {
    data.translateComments = false
  }
  if (typeof data.translationTargetLanguage !== 'string' || !data.translationTargetLanguage.trim()) {
    data.translationTargetLanguage = null
  }
  if (typeof data.pullToRefreshEnabled !== 'boolean') {
    data.pullToRefreshEnabled = true
  }
  if (typeof data.replaceWatchNavigation !== 'boolean') {
    data.replaceWatchNavigation = false
  }
  if (typeof data.miniPlayer !== 'boolean') {
    data.miniPlayer = false
  }
  // PlayerFrame reads this one straight out of the store and does arithmetic
  // on it, so anything unexpected has to be replaced, not defaulted.
  data.miniPlayerPosition = getMiniPlayerPosition(data)
  delete (data as { miniPlayerCorner?: unknown }).miniPlayerCorner
  if (typeof data.pictureInPicture !== 'boolean') {
    data.pictureInPicture = false
  }
  if (typeof data.proxyEnabled !== 'boolean') {
    data.proxyEnabled = false
  }
  if (data.proxyType !== 'http' && data.proxyType !== 'socks') {
    data.proxyType = 'http'
  }
  if (typeof data.proxyHost !== 'string') {
    data.proxyHost = ''
  }
  if (typeof data.proxyPort !== 'string') {
    data.proxyPort = ''
  }
  if (typeof data.defaultZoom !== 'number') {
    data.defaultZoom = 100
  }
  return data
}

export const getSettingsSnapshot = (value: Partial<Store> | undefined = settings$.get()): SettingsSnapshot => ({
  language: normalizeI18nLanguage(value?.language),
  librarySort: value?.librarySort === 'oldest' || value?.librarySort === 'title' ? value.librarySort : 'newest',
  libraryFolderId: typeof value?.libraryFolderId === 'string' ? value.libraryFolderId : null,
  hideYTMusic: value?.hideYTMusic !== false,
  home: value?.home === 'yt-music' && value?.hideYTMusic === false ? 'yt-music' : 'yt',

  autoHideHeader: Boolean(value?.autoHideHeader),
  autoHideSidebar: Boolean(value?.autoHideSidebar),
  doubleTapToToggleHeader: Boolean(value?.doubleTapToToggleHeader),
  translateComments: Boolean(value?.translateComments),
  translationTargetLanguage:
    typeof value?.translationTargetLanguage === 'string' && value.translationTargetLanguage.trim()
      ? value.translationTargetLanguage
      : null,
  hideToolbarWhenScrolled: Boolean(value?.hideToolbarWhenScrolled),
  headerPosition: value?.headerPosition === 'bottom' ? 'bottom' : 'top',
  feedsEnabled: typeof value?.feedsEnabled === 'boolean' ? value.feedsEnabled : true,
  checkUpdates: Boolean(value?.checkUpdates),
  feedNotificationsEnabled: Boolean(value?.feedNotificationsEnabled),
  feedPosts: Boolean(value?.feedPosts),
  hideShorts: typeof value?.hideShorts === 'boolean' ? value.hideShorts : true,
  hideShortsInNavbar: Boolean(value?.hideShortsInNavbar),
  hideMixPlaylist: Boolean(value?.hideMixPlaylist),
  shelfOnFeed: typeof value?.shelfOnFeed === 'boolean' ? value.shelfOnFeed : true,
  keepHistory: typeof value?.keepHistory === 'boolean' ? value.keepHistory : true,
  replaceWatchNavigation: Boolean(value?.replaceWatchNavigation),
  forceLandscape: value?.forceLandscape === true,
  miniPlayer: typeof value?.miniPlayer === 'boolean' ? value.miniPlayer : false,
  miniPlayerPosition: getMiniPlayerPosition(value),
  pictureInPicture: Boolean(value?.pictureInPicture),
  preferH264: Boolean(value?.preferH264),
  clickbaitThumbnail: ['hq1', 'hq2', 'hq3'].includes(value?.clickbaitThumbnail || '')
    ? (value?.clickbaitThumbnail as SettingsSnapshot['clickbaitThumbnail'])
    : 'default',
  playbackRate: typeof value?.playbackRate === 'number' ? value.playbackRate : 1,
  playbackQuality: typeof value?.playbackQuality === 'string' ? value.playbackQuality : 'auto',
  disableAutoplay: typeof value?.disableAutoplay === 'boolean' ? value.disableAutoplay : false,
  restoreOnStart: typeof value?.restoreOnStart === 'boolean' ? value.restoreOnStart : false,
  pullToRefreshEnabled: typeof value?.pullToRefreshEnabled === 'boolean' ? value.pullToRefreshEnabled : true,
  sponsorBlock: typeof value?.sponsorBlock === 'boolean' ? value.sponsorBlock : true,
  blockAds: typeof value?.blockAds === 'boolean' ? value.blockAds : true,
  discordPresence: Boolean(value?.discordPresence),
  showDislikes: Boolean(value?.showDislikes),
  showOriginalVideoTitle: Boolean(value?.showOriginalVideoTitle),
  useSystemCaptionStyle: Boolean(value?.useSystemCaptionStyle),
  playerGestures: typeof value?.playerGestures === 'boolean' ? value.playerGestures : true,
  gestureFullscreenSwipe: typeof value?.gestureFullscreenSwipe === 'boolean' ? value.gestureFullscreenSwipe : true,
  gestureScrub: typeof value?.gestureScrub === 'boolean' ? value.gestureScrub : true,
  gestureDoubleTapSeek: typeof value?.gestureDoubleTapSeek === 'boolean' ? value.gestureDoubleTapSeek : true,
  gestureEdgeLevels: typeof value?.gestureEdgeLevels === 'boolean' ? value.gestureEdgeLevels : true,
  gestureHoldSpeed: typeof value?.gestureHoldSpeed === 'boolean' ? value.gestureHoldSpeed : true,
  gestureHints: typeof value?.gestureHints === 'boolean' ? value.gestureHints : true,
  gestureHintsResetAt: typeof value?.gestureHintsResetAt === 'number' ? value.gestureHintsResetAt : 0,
  watchChapters: typeof value?.watchChapters === 'boolean' ? value.watchChapters : true,
  showBackButtonInHeader: Boolean(value?.showBackButtonInHeader),
  showForwardButtonInHeader: Boolean(value?.showForwardButtonInHeader),
  showHomeButtonInHeader: Boolean(value?.showHomeButtonInHeader),
  showHistoryButtonInHeader: Boolean(value?.showHistoryButtonInHeader),
  showReloadButtonInHeader: Boolean(value?.showReloadButtonInHeader),
  showPlaybackSpeedControl: Boolean(value?.showPlaybackSpeedControl),
  showPlaybackQualityControl: Boolean(value?.showPlaybackQualityControl),
  showSleepTimerButtonInHeader: Boolean(value?.showSleepTimerButtonInHeader),
  showLibraryButtonInHeader:
    typeof value?.showLibraryButtonInHeader === 'boolean' ? value.showLibraryButtonInHeader : true,
  showStarButtonInHeader: typeof value?.showStarButtonInHeader === 'boolean' ? value.showStarButtonInHeader : true,
  showQueueButtonInHeader: typeof value?.showQueueButtonInHeader === 'boolean' ? value.showQueueButtonInHeader : true,
  showScriptsButtonInHeader:
    typeof value?.showScriptsButtonInHeader === 'boolean' ? value.showScriptsButtonInHeader : true,
  toolbarButtonOrder: sanitizeToolbarButtonOrder(value?.toolbarButtonOrder),
  toolbarMenuButtons: sanitizeToolbarMenuButtons(value?.toolbarMenuButtons),
  showMediaNotificationPrevButton:
    typeof value?.showMediaNotificationPrevButton === 'boolean' ? value.showMediaNotificationPrevButton : true,
  showMediaNotificationNextButton:
    typeof value?.showMediaNotificationNextButton === 'boolean' ? value.showMediaNotificationNextButton : true,
  showMediaNotificationRewindButton:
    typeof value?.showMediaNotificationRewindButton === 'boolean' ? value.showMediaNotificationRewindButton : true,
  showMediaNotificationForwardButton:
    typeof value?.showMediaNotificationForwardButton === 'boolean' ? value.showMediaNotificationForwardButton : true,
  showMediaNotificationSpeedButton: Boolean(value?.showMediaNotificationSpeedButton),
  showMediaNotificationCloseButton: Boolean(value?.showMediaNotificationCloseButton),
  userAgent: typeof value?.userAgent === 'string' ? value.userAgent : '',
  desktopMode: Boolean(value?.desktopMode),
  desktopModeYT: Boolean(value?.desktopModeYT),
  defaultZoom: typeof value?.defaultZoom === 'number' ? value.defaultZoom : 100,
  theme: value?.theme === 'dark' || value?.theme === 'light' ? value.theme : null,
  dynamicColor: typeof value?.dynamicColor === 'boolean' ? value.dynamicColor : false,
  accent: normalizeAccent(value?.accent),
  glassTheme: typeof value?.glassTheme === 'boolean' ? value.glassTheme : true,
  reduceEffects: typeof value?.reduceEffects === 'boolean' ? value.reduceEffects : false,
  proxyEnabled: Boolean(value?.proxyEnabled),
  proxyType: value?.proxyType === 'socks' ? 'socks' : 'http',
  proxyHost: typeof value?.proxyHost === 'string' ? value.proxyHost : '',
  proxyPort: typeof value?.proxyPort === 'string' ? value.proxyPort : '',
})

export const settings$ = observable<Store>({
  language: null,
  setLanguage: (language) => {
    settings$.language.set(normalizeI18nLanguage(language))
  },
  home: 'yt',
  hideYTMusic: true,
  isYTMusic: (): boolean => settings$.home.get() === 'yt-music' && !settings$.hideYTMusic.get(),

  autoHideHeader: false,
  autoHideSidebar: false,
  doubleTapToToggleHeader: false,
  translateComments: false,
  translationTargetLanguage: null,
  hideToolbarWhenScrolled: false,
  headerPosition: 'top',
  feedsEnabled: true,
  checkUpdates: false,
  feedNotificationsEnabled: false,
  feedPosts: false,
  hideShorts: true,
  hideShortsInNavbar: false,
  hideMixPlaylist: false,
  shelfOnFeed: true,
  keepHistory: true,
  replaceWatchNavigation: false,
  forceLandscape: false,
  miniPlayer: false,
  miniPlayerPosition: { x: 1, y: 1 },
  pictureInPicture: false,
  preferH264: false,
  clickbaitThumbnail: 'default',
  playbackRate: 1,
  playbackQuality: 'auto',
  disableAutoplay: false,
  restoreOnStart: false,
  pullToRefreshEnabled: true,
  sponsorBlock: true,
  blockAds: true,
  discordPresence: false,
  showDislikes: false,
  showOriginalVideoTitle: false,
  useSystemCaptionStyle: false,
  playerGestures: true,
  gestureFullscreenSwipe: true,
  gestureScrub: true,
  gestureDoubleTapSeek: true,
  gestureEdgeLevels: true,
  gestureHoldSpeed: true,
  gestureHints: true,
  gestureHintsResetAt: 0,
  watchChapters: true,
  showBackButtonInHeader: false,
  showForwardButtonInHeader: false,
  showHomeButtonInHeader: false,
  showHistoryButtonInHeader: true,
  showReloadButtonInHeader: false,
  showPlaybackSpeedControl: false,
  showPlaybackQualityControl: false,
  showSleepTimerButtonInHeader: false,
  showLibraryButtonInHeader: true,
  showStarButtonInHeader: true,
  showQueueButtonInHeader: true,
  showScriptsButtonInHeader: true,
  toolbarButtonOrder: defaultToolbarButtonOrder,
  toolbarMenuButtons: [],
  showMediaNotificationPrevButton: true,
  showMediaNotificationNextButton: true,
  showMediaNotificationRewindButton: true,
  showMediaNotificationForwardButton: true,
  showMediaNotificationSpeedButton: false,
  showMediaNotificationCloseButton: false,
  userAgent: '',
  desktopMode: false,
  desktopModeYT: false,
  defaultZoom: 100,
  librarySort: 'newest',
  libraryFolderId: null,
  // Web used to force dark: the desktop build looked wrong in light mode, so
  // the choice was removed instead of fixed. The theme setting is the fix.
  theme: null,
  dynamicColor: false,
  accent: 'aurora',
  glassTheme: true,
  reduceEffects: false,
  proxyEnabled: false,
  proxyType: 'http',
  proxyHost: '',
  proxyPort: '',
  proxyUsername: '',
  proxyPassword: '',
  downloadPath: '',
  downloadUseCookies: false,
  downloadPresets: [],
  lastYtDlpUpdate: 0,
  settingsVersion: SETTINGS_VERSION,
})

syncObservable(settings$, {
  persist: {
    name: 'settings',
    plugin: ObservablePersistMMKV,
    transform: {
      load: (data: Store) => normalizeSettings(migrateSettings(data)),
    },
  },
})

/*
 * Puts every plain option back to the value it started with. Credentials,
 * download paths and the persisted-shape version are left alone on purpose:
 * they are device state, not preferences, and wiping them would silently sign
 * the user out of their proxy.
 */
export function resetSettings(): Partial<SettingsSnapshot> {
  const snapshot: Record<string, unknown> = {}
  const store = settings$ as unknown as Record<string, { peek?: () => unknown; set: (value: unknown) => void }>
  for (const [key, value] of Object.entries(SETTINGS_DEFAULTS)) {
    const field = store[key]
    if (!field?.set) continue
    snapshot[key] = field.peek?.()
    field.set(value)
  }
  return snapshot as Partial<SettingsSnapshot>
}

/** Undo for resetSettings: only the keys the reset touched come back. */
export function restoreSettings(snapshot: Partial<SettingsSnapshot>) {
  const store = settings$ as unknown as Record<string, { set: (value: unknown) => void } | undefined>
  for (const [key, value] of Object.entries(snapshot)) {
    if (value !== undefined && store[key]?.set) store[key].set(value)
  }
}

export const ZOOM_PRESETS = [50, 75, 90, 100, 110, 125, 150, 175, 200, 250, 300]
