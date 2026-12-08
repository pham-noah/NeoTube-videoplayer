import MaterialIcons from '@react-native-vector-icons/material-icons'
import { setStringAsync } from 'expo-clipboard'
import { useTwColor } from '@/lib/theme'
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps } from 'react'
import { useValue, useObserveEffect } from '@legendapp/state/react'
import { ui$, updateUrl } from '@/states/ui'
import { tabs$ } from '@/states/tabs'
import { queue$ } from '@/states/queue'
import { settings$ } from '@/states/settings'
import { requestNotificationPermissionForPlayback } from '@/lib/feed-notifications'
import { resetFeedGate, setFeedGate } from '@/states/feed-gate'
import { watchLoadUrl } from '@/lib/watch-load-url'
import { bookmarks$, newBookmark } from '@/states/bookmarks'
import { createLogger } from '@/lib/log'
import { EmbedVideoModal } from '@/components/modal/EmbedVideoModal'
import NouTubeViewModule, { NouTubeView } from '@/modules/nou-tube-view'
import { Animated, AppState, Easing, StyleSheet, useColorScheme, View } from 'react-native'
import { setPageUrl } from '@/lib/page'
import { advanceQueue, trackQueuePlaying } from '@/lib/queue'
import { getLastPlaying } from '@/lib/last-playing'
import { normalizeUrl } from '@/lib/url'
import { showToast } from '@/lib/toast'
import { clsx, desktopPlatform, isAndroid, isIos, isWeb, nIf } from '@/lib/utils'
import { NouHeader } from '../header/NouHeader'
import { WebviewContainer } from './webview-container'
import { PageLoadError } from './PageLoadError'
import { PageSwitchOverlay } from './PageSwitchOverlay'
import { useReducedMotion } from '@/lib/hooks/useReducedMotion'
import {
  browseSwap$,
  consumeSwap,
  homeUrl,
  noteLoad,
  needsLoad,
  otherHome,
  otherSlot,
  warmInactive,
  type BrowseSlot,
} from '@/states/browse-swap'
import { syncSupabase } from '@/lib/supabase/sync'
import { useAccountChoicePrompt } from '@/lib/hooks/useAccountChoicePrompt'
import { auth$ } from '@/states/auth'
import { useMe } from '@/lib/hooks/useMe'
import { mainClient } from '@/lib/main-client'
import { taskbarControls } from '@/lib/taskbar-controls'
import { onDownloadProgress } from '@/lib/download-progress'
import { describeDownloadError } from '@/lib/download-error'
import { t } from 'i18next'
import { downloads$ } from '@/states/downloads'
import { resolveUserAgent } from '@/lib/useragent'
import { retryNativeViewCall } from '@/lib/native-view-call'
import { openPastedUrl } from '@/lib/paste-url'
import { usePasteUrl } from '@/lib/hooks/usePasteUrl'
import { useWebviewFocusReturn } from '@/lib/hooks/useWebviewFocusReturn'
import { history$ } from '@/states/history'
import { sleepTimer$ } from '@/states/sleep-timer'
import { toWatchMarks } from '@/lib/watch-marks'
import { watchMarksScript } from './content-bridge'
import { buildUserScriptSources, userScriptsInvalidationSource } from '@/lib/user-styles'
import { getUserStylesSnapshot, userStyles$ } from '@/states/user-styles'
import { blocklist$, getBlocklistSnapshot } from '@/states/blocklist'
import { FORK } from '@/lib/fork'
import { addSystemCaptionStyleListener } from '@/lib/system-captions'
import { addSystemDesktopModeListener, getSystemDesktopMode } from '@/lib/desktop-mode'
import { addPictureInPictureListener } from '@/lib/picture-in-picture'
import { useDesktopMode } from '@/lib/hooks/useDesktopMode'
import { SettingsModal } from '../modal/SettingsModal'
import { PlayerFrame } from './PlayerFrame'
import { GoogleLoginNotice } from './GoogleLoginNotice'
import { FeedGateNotice } from './FeedGateNotice'
import { KeepWatchingShelf } from './KeepWatchingShelf'
import { UpNextBar } from './UpNextBar'
import { RowActionSheet } from '../row/RowActionSheet'
import type { Item } from '../menu/NouMenu'
import { share } from '@/lib/share'
import {
  closePlayer,
  isSplitWatchEnabled,
  isWatchUrl,
  openInPlayer,
  openInBrowse,
  reapplyPlayerMode,
  bindBrowseWebview,
  setPlayerWebview,
  setSplitPageUrl,
  syncBrowseMute,
  syncForegroundWebview,
  warmPlayerWebview,
} from '@/lib/split-view'
import {
  executeQuietly,
  getContentSettingsSnapshot,
  hasRestored,
  markRestored,
  onScroll,
  restoreLastPlaying,
  settingsSyncScript,
  sleepTimerScript,
  splitRolePrelude,
} from './content-bridge'
import { DesktopTabView } from './desktop-tab-view'
import { progressWrite } from '@/lib/download-progress-merge'

const logger = createLogger('sync')
// Coming back to the app syncs at most this often.
const RETURN_SYNC_THROTTLE_MS = 30 * 1000

export const MainPageContent: React.FC<{ contentJs: string }> = ({ contentJs }) => {
  const pageUrl = useValue(ui$.pageUrl)
  const embedVideoId = useValue(ui$.embedVideoId)
  usePasteUrl()
  useWebviewFocusReturn()
  const tabs = useValue(tabs$.tabs)
  const activeTabIndex = useValue(tabs$.activeTabIndex)
  const activeTabId = tabs[activeTabIndex]?.id
  const activePageUrl = useValue(tabs$.activePageUrl)
  useEffect(() => {
    if (isWeb) {
      taskbarControls.setActiveTab(activeTabId)
    }
  }, [activeTabId])
  const currentPageUrl = isWeb ? activePageUrl : pageUrl
  // Portrait everywhere, unconditionally. Nothing in the app rotates except an
  // explicit fullscreen request, which is handled natively by
  // fullscreenOrientationFor and is the one place landscape is wanted.
  useEffect(() => {
    if (isWeb) {
      return
    }
    NouTubeViewModule.setPortraitLock?.(true)
  }, [currentPageUrl])
  // Two browsing slots (states/browse-swap.ts): one on screen, one holding the
  // other home so the toggle is a flip. Every caller keeps using `nativeRef`;
  // which view it resolves to follows the active slot.
  const nativeARef = useRef<typeof NouTubeViewModule>(null)
  const nativeBRef = useRef<typeof NouTubeViewModule>(null)
  const nativeRef = useMemo(
    () => ({
      get current(): typeof NouTubeViewModule | null {
        return browseSwap$.active.peek() === 'b' ? nativeBRef.current : nativeARef.current
      },
    }),
    [],
  )
  const playerRef = useRef<typeof NouTubeViewModule>(null)
  const splitWatchView = useValue(settings$.miniPlayer) && isAndroid
  const playerUrl = useValue(ui$.playerUrl)
  const playerMode = useValue(ui$.playerMode)
  const playerFull = playerMode === 'full'
  const playerMini = playerMode === 'mini'
  const [playerPlaying, setPlayerPlaying] = useState(false)
  const playerPageUrl = useValue(ui$.playerPageUrl)
  const browsePageUrl = useValue(ui$.browsePageUrl)
  const hideShorts = useValue(settings$.hideShorts)
  const isYTMusic = useValue(settings$.isYTMusic)
  const autoHideHeader = useValue(settings$.autoHideHeader)
  const hideToolbarWhenScrolled = useValue(settings$.hideToolbarWhenScrolled)
  const doubleTapToToggleHeader = useValue(settings$.doubleTapToToggleHeader)
  const translateComments = useValue(settings$.translateComments)
  const translationTargetLanguage = useValue(settings$.translationTargetLanguage)
  const headerPosition = useValue(settings$.headerPosition)
  const headerHeight = useValue(ui$.headerHeight)
  const headerShown = useValue(ui$.headerShown)
  const pictureInPicture = useValue(ui$.pictureInPicture)
  const pullToRefreshEnabled = useValue(settings$.pullToRefreshEnabled)
  const defaultZoom = useValue(settings$.defaultZoom)
  const customUserAgent = useValue(settings$.userAgent)
  // Seeded before the first render reads it, so a start on an external display
  // mounts the webview with the desktop user agent instead of loading the
  // mobile site and reloading right after.
  const seededSystemDesktopMode = useRef(false)
  if (!seededSystemDesktopMode.current) {
    seededSystemDesktopMode.current = true
    ui$.systemDesktopMode.set(getSystemDesktopMode())
  }
  const desktopMode = useDesktopMode(isYTMusic)
  const preferH264 = useValue(settings$.preferH264)
  const clickbaitThumbnail = useValue(settings$.clickbaitThumbnail)
  const blocklistState = useValue(blocklist$)
  const [blocklistSynced, setBlocklistSynced] = useState(!isWeb)
  // Set once the native view gives up retrying a failed navigation (#339).
  // Kept per webview: an error belongs to the page that raised it, and showing
  // the browsing one's over the player -- or the other way round -- would cover
  // a page that loaded perfectly well.
  type LoadError = { url: string; description?: string; canReload: boolean }
  const [loadErrors, setLoadErrors] = useState<{ browse: LoadError | null; player: LoadError | null }>({
    browse: null,
    player: null,
  })
  // A long press on a feed row (content/video-context.ts). The sheet offers what
  // the row's own menu does, because the thumbnail is the bigger target.
  const [videoContext, setVideoContext] = useState<{ url: string; title: string } | null>(null)
  // The sheet's items carry the same icons the old native context menu drew
  // next to them, in the app's own theme rather than the system dialog's.
  const tw = useTwColor()
  const isDark = useColorScheme() !== 'light'
  const contextIconColor = isDark ? tw('zinc-300') : tw('slate-600')
  const videoContextItems = useMemo(
    () => (videoContext ? buildVideoContextItems(videoContext, contextIconColor) : []),
    [videoContext, contextIconColor],
  )
  const setLoadError = useCallback((view: 'browse' | 'player', error: LoadError | null) => {
    // An error ends the wait: the overlay must not outlive the navigation it
    // was covering (the error page has its own retry affordance).
    if (error) {
      ui$.switchingPage.set(false)
    }
    setLoadErrors((current) => (current[view] === error ? current : { ...current, [view]: error }))
  }, [])
  const loadError = (splitWatchView && playerFull ? loadErrors.player : loadErrors.browse) ?? null
  const historyBookmarks = useValue(history$.bookmarks)
  // What the feed will be allowed to draw. Rebuilt only when history moves, and
  // sent to the page below, because finishing a video in one tab should not need
  // a reload before the browse page stops offering it.
  const watchMarks = useMemo(() => toWatchMarks(historyBookmarks), [historyBookmarks])
  // Read here so a page that loads mid-timer is told about the deadline at the
  // same moment it is told its settings.
  const sleepEndsAt = useValue(sleepTimer$.expiresAtMs)
  // The prelude carries translated sentences, so the prelude has to be rebuilt
  // when the language changes rather than whenever this component happens to
  // re-render next.
  const preludeLanguage = useValue(settings$.language)
  // Reads the stores at call time, so its identity never has to change.
  const buildPrelude = useCallback(
    () =>
      `window.NouTubeInitialSettings = ${JSON.stringify(getContentSettingsSnapshot())};` +
      `window.NouTubeHideShorts = ${settings$.hideShorts.get() ? 'true' : 'false'};` +
      `window.NouTubePreferH264 = ${settings$.preferH264.get() ? 'true' : 'false'};` +
      `window.NouTubeClickbaitThumbnail = ${JSON.stringify(settings$.clickbaitThumbnail.get())};` +
      `window.NouTubeUserStyles = ${JSON.stringify(getUserStylesSnapshot())};` +
      `window.NouTubeBlocklist = ${JSON.stringify(getBlocklistSnapshot())};` +
      `window.NouTubeDownloads = ${isIos ? 'false' : 'true'};`,
    [],
  )
  // Subscribed so the next document starts with the current preference: the
  // prelude decides what the in-page interceptor strips before the page renders,
  // and the post-load sync cannot bring back data stripped on the way in.
  const blockAds = useValue(settings$.blockAds)
  // Subscribed so a saved or toggled script reaches the next document start.
  const userStylesState = useValue(userStyles$)
  const userScriptsOnStart = buildUserScriptSources(getUserStylesSnapshot(userStylesState))
  // Everything the prelude carries, in string form. The prelude itself is only
  // rebuilt when one of these strings changes -- and a string compares by value,
  // so a re-render that changed nothing costs a compare rather than a rebuild.
  // Deliberately not memoised: getContentSettingsSnapshot() reads the store, and
  // turning it into a string here is the cheapest way to notice whether anything
  // in it moved.
  const contentSettingsJson = JSON.stringify({ ...getContentSettingsSnapshot(), blockAds })
  const userStylesJson = useMemo(() => JSON.stringify(getUserStylesSnapshot(userStylesState)), [userStylesState])
  const blocklistJson = useMemo(() => JSON.stringify(getBlocklistSnapshot(blocklistState)), [blocklistState])
  const watchMarksJson = useMemo(() => JSON.stringify(watchMarks), [watchMarks])
  /*
   * Rebuilt only when something it carries actually changed. The concatenation
   * with the content bundle is ~200 KB, and this component re-renders on every
   * observable it reads -- history moves while a video plays, the header hides
   * and shows -- so building it inside the JSX handed the native views a new
   * value to compare and marshal on every one of those, for a string that was
   * byte-identical.
   */
  const preludeJs = useMemo(
    () =>
      `window.NouTubeNoAdRequests = ${isAndroid || isIos};` +
      `window.NouTubeInitialSettings = ${contentSettingsJson};` +
      `window.NouTubeHideShorts = ${hideShorts ? 'true' : 'false'};` +
      `window.NouTubePreferH264 = ${preferH264 ? 'true' : 'false'};` +
      `window.NouTubeClickbaitThumbnail = ${JSON.stringify(clickbaitThumbnail)};` +
      `window.NouTubeUserStyles = ${userStylesJson};` +
      `window.NouTubeBlocklist = ${blocklistJson};` +
      `window.NouTubeDownloads = ${isIos ? 'false' : 'true'};` +
      // A page that loads while the timer runs still has to land on silence
      // rather than on a cut (content/sleep-fade.ts).
      `window.NouTubeSleepEndsAt = ${sleepEndsAt == null ? 'null' : sleepEndsAt};` +
      // What the page already knows about your watching, so the first paint of the
      // feed carries the ticks instead of correcting itself a moment later.
      `window.NouTubeWatchMarks = ${watchMarksJson};` +
      // The content bundle is compiled once and cannot translate itself, so its
      // two sentences arrive from here.
      `window.NouTubeStrings = ${JSON.stringify({
        swipeUp: t('gestures.swipeUp'),
        swipeDown: t('gestures.swipeDown'),
        dragScrub: t('gestures.dragScrub'),
        doubleTap: t('gestures.doubleTap'),
        holdSpeed: t('gestures.holdSpeed'),
        description: t('player.description'),
        exitFullscreen: t('player.exitFullscreen'),
        lock: t('player.lock'),
        unlock: t('player.unlock'),
        speed: t('player.speed'),
        quality: t('player.quality'),
        switchSide: t('player.switchSide'),
        close: t('player.close'),
        copy: t('player.copy'),
        copied: t('player.copied'),
        controls: t('player.controls'),
        captions: t('player.captions'),
        chapters: t('player.chapters'),
        view: t('player.view'),
        fit: t('player.fit'),
        fill: t('player.fill'),
      })};`,
    [
      contentSettingsJson,
      hideShorts,
      preferH264,
      clickbaitThumbnail,
      userStylesJson,
      blocklistJson,
      sleepEndsAt,
      watchMarksJson,
      preludeLanguage,
    ],
  )
  // The script each native view starts a document with: the same string and the
  // same identity, so a re-render hands the view nothing new to compare or send.
  const browseScript = useMemo(
    () => `window.isAndroid = true;\n${splitRolePrelude(splitWatchView, 'browse')}\n${preludeJs}\n${contentJs}`,
    [splitWatchView, preludeJs, contentJs],
  )
  const playerStartScript = useMemo(
    () =>
      `window.isAndroid = true;\n${splitRolePrelude(splitWatchView, 'player', playerMini)}window.NouTubePlayerWarmup = window.NouTubePlayerWarmup || ${!playerUrl};\n${preludeJs}\n${contentJs}`,
    [splitWatchView, playerMini, playerUrl, preludeJs, contentJs],
  )
  const embedStartScript = useMemo(
    () => `${isWeb ? 'window.isAndroid = false;' : 'window.isAndroid = true;'}\n${preludeJs}\n${contentJs}`,
    [isWeb, preludeJs, contentJs],
  )
  const { userId, me } = useMe()
  useAccountChoicePrompt()
  const userAgent = resolveUserAgent(isIos ? 'ios' : isWeb ? 'web' : 'android', customUserAgent, desktopMode)
  const getNoutube = useCallback(() => ui$.webview.get() || nativeRef.current, [])
  const nativeDoubleTapHeader = isAndroid && doubleTapToToggleHeader
  // Native has no vertical sidebar layout, so the toolbar overlays the page in
  // portrait and landscape alike.
  const nativeHeaderOverlays = !isWeb && (autoHideHeader || hideToolbarWhenScrolled || nativeDoubleTapHeader)
  // The native gesture listener emits a bridge message on every scroll frame, so
  // it is only switched on while a header that reacts to scrolling is in play.
  // Everything else is a message the JS handler discards on arrival.
  useEffect(() => {
    if (isWeb) {
      return
    }
    NouTubeViewModule.setScrollTracking(nativeHeaderOverlays)
  }, [nativeHeaderOverlays])
  const nativeHeaderInset = nativeHeaderOverlays && headerShown && !pictureInPicture ? headerHeight : 0

  useEffect(() => {
    if (isWeb) {
      // The main process filters the server-rendered ytInitialData, so it needs
      // the blocklist and the ad blocking preference before any webview starts
      // navigating.
      void Promise.all([
        mainClient.setBlocklist(getBlocklistSnapshot()),
        mainClient.setBlockAds(settings$.blockAds.peek()),
      ])
        .catch(() => undefined)
        .then(() => setBlocklistSynced(true))
    }

    // Background yt-dlp update every 2 weeks
    const TWO_WEEKS = 14 * 24 * 60 * 60 * 1000
    const now = Date.now()
    const lastUpdate = settings$.lastYtDlpUpdate.get()
    if (now - lastUpdate > TWO_WEEKS) {
      mainClient.updateYtDlp().then(() => {
        settings$.lastYtDlpUpdate.set(now)
      })
    }

    return onDownloadProgress((payload) => {
      const current = downloads$[payload.url].get()
      if (!current) return

      const next = progressWrite(current, payload)
      if (next) downloads$[payload.url].assign(next)
      if (payload.done) {
        if (payload.error) {
          console.error('download error', payload)
          const { messageKey, detail } = describeDownloadError(payload.line || '', isIos)
          downloads$[payload.url].assign({
            phase: 'error',
            errorMsg: messageKey ? t(messageKey) : detail || t('modals.downloadFailed'),
          })
        } else if (payload.cancelled) {
          downloads$[payload.url].assign({
            phase: 'cancelled',
            progress: 0,
            progressLine: '',
            savedPath: '',
            sizeBytes: 0,
          })
        } else {
          downloads$[payload.url].assign({
            progress: 100,
            savedPath: payload.filePath || '',
            sizeBytes: payload.sizeBytes ?? 0,
            phase: 'done',
          })
        }
      }
    })
  }, [])

  // The idle slot holds the other home; see states/browse-swap.ts.
  const swapActive = useValue(browseSwap$.active)
  const swapWarm = useValue(browseSwap$.warm)
  const swapHome = useValue(browseSwap$[swapActive])
  const swapSlot = otherSlot(swapActive)
  const mountA = swapActive === 'a' || swapWarm != null
  const mountB = swapActive === 'b' || swapWarm != null
  const reduceMotion = useReducedMotion()
  const [swapFade] = useState(() => new Animated.Value(1))

  useEffect(() => {
    if (reduceMotion) {
      swapFade.setValue(1)
      return
    }
    // The destination is already painted when the slots flip, so the flip is
    // all there is to animate -- a short fade keeps it from reading as a jump
    // cut on a screen that did not move.
    swapFade.setValue(0)
    Animated.timing(swapFade, {
      toValue: 1,
      duration: 180,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start()
  }, [swapActive, reduceMotion, swapFade])

  // Back, forward, pause and the rest go through ui$.webview, which was handed
  // the first slot at mount. After a flip it has to name the slot on screen.
  const firstSwapRun = useRef(true)
  useEffect(() => {
    if (firstSwapRun.current) {
      firstSwapRun.current = false
      return
    }
    // Split view keeps its own copy of what each webview is showing, and the
    // slot that just came forward never reported its load. Set before the
    // rebind: setBrowseWebview copies that copy into pageUrl.
    if (splitWatchView) {
      setSplitPageUrl('browse', ui$.url.peek())
    }
    const view = swapActive === 'b' ? nativeBRef.current : nativeARef.current
    if (view) {
      // Binding, not just assigning: the slot that comes forward has to be told
      // the mute rule too (lib/split-view.ts `bindBrowseWebview`).
      bindBrowseWebview(view)
    }
  }, [swapActive, splitWatchView])

  // Warm the other home in the idle slot once the page on screen has settled,
  // so the toggle only has to flip. Delayed out of the current page's load.
  useEffect(() => {
    if (isWeb || !swapHome) {
      return
    }
    const timer = setTimeout(() => {
      // Nobody is looking: a page built now is work on a screen that is off,
      // and the switch will take the normal path if it is needed.
      if (AppState.currentState !== 'active') {
        return
      }
      warmInactive(otherHome(swapHome))
    }, 2500)
    return () => clearTimeout(timer)
  }, [swapHome])

  useEffect(() => {
    if (isWeb || !swapWarm) {
      return
    }
    // Already holds that home (or is loading it): nothing to do.
    if (!needsLoad(swapSlot, swapWarm)) {
      return
    }
    const ref = swapSlot === 'b' ? nativeBRef : nativeARef
    const timer = setTimeout(() => ref.current?.loadUrl(homeUrl(swapWarm)), 50)
    return () => clearTimeout(timer)
  }, [swapWarm, swapSlot])

  // Every live browsing page, not just the one on screen: the idle slot is a
  // loaded YouTube page too, and a setting changed while it was hidden used to
  // reach only the visible slot -- so flipping to it showed the old blocklist,
  // the old user styles and the old watch marks until it happened to reload.
  const nativeViews = useCallback(
    () => [nativeARef.current, nativeBRef.current, playerRef.current].filter(Boolean) as any[],
    [],
  )

  // Pushed rather than left to the next load: a video watched to the end while
  // the browse page sits behind it would otherwise carry on being offered as
  // unwatched until that page happened to reload.
  useEffect(() => {
    const script = watchMarksScript(watchMarks)
    for (const ref of nativeViews()) {
      executeQuietly(ref, script)
    }
    // nativeViews is rebuilt on every render by design; the marks are the signal.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watchMarks])

  const toggleShorts = useCallback(
    (hide?: boolean) => {
      for (const ref of nativeViews()) {
        executeQuietly(ref, hide ? 'window.NouTube?.hideShorts?.()' : 'window.NouTube?.showShorts?.()')
      }
    },
    [nativeViews],
  )

  const syncUserStylesToWebview = useCallback(() => {
    const snapshot = getUserStylesSnapshot()
    const value = JSON.stringify(snapshot)
    for (const ref of nativeViews()) {
      executeQuietly(ref, `window.NouTube?.setUserStyles?.(${value})`)
      executeQuietly(ref, userScriptsInvalidationSource)
      for (const source of buildUserScriptSources(snapshot)) {
        executeQuietly(ref, source)
      }
    }
  }, [nativeViews])

  const syncBlocklistToWebview = useCallback(() => {
    const snapshot = getBlocklistSnapshot()
    const value = JSON.stringify(snapshot)
    for (const ref of nativeViews()) {
      executeQuietly(ref, `window.NouTube?.setBlocklist?.(${value})`)
    }
    if (isWeb) {
      void mainClient.setBlocklist(snapshot)
    }
  }, [nativeViews])

  const syncSettingsToWebview = useCallback(() => {
    const settings = getContentSettingsSnapshot()
    const value = JSON.stringify(settings)
    for (const ref of nativeViews()) {
      executeQuietly(ref, settingsSyncScript(value))
    }
    if (isWeb) {
      // Electron strips ads in the main process rather than in the page (see
      // content/main.ts), so the preference has to reach it as well; it applies
      // from the next request on.
      void mainClient.setBlockAds(settings.blockAds)
    }
  }, [nativeViews])

  /* The timer starts, extends and clears without a reload, so the page has to be
   * told each time (content/sleep-fade.ts keeps the ramp). */
  useEffect(() => {
    for (const ref of nativeViews()) {
      executeQuietly(ref, sleepTimerScript(sleepEndsAt))
    }
  }, [sleepEndsAt, nativeViews])

  // The url observer below fires once as it mounts. When the restore above put
  // the video straight into the player, that first fire is the browsing page's
  // own url and would send it back to the front, hiding the restored video.
  const skipFirstUrlObserve = useRef(false)

  useEffect(() => {
    if (isWeb || ui$.url.get()) {
      return
    }
    // Start straight on the last playing video with its position in the url:
    // loading home first and letting the page restore itself loads twice, the
    // first time from 0.
    const lastPlaying = settings$.restoreOnStart.get() ? getLastPlaying() : undefined
    const home = isYTMusic ? 'https://music.youtube.com' : 'https://m.youtube.com'
    if (lastPlaying) {
      markRestored()
      const url = normalizeUrl(lastPlaying.url)
      // In the split view the restored video belongs to the player, and the
      // browsing webview still needs a page of its own to come back to.
      if (isSplitWatchEnabled() && isWatchUrl(url)) {
        skipFirstUrlObserve.current = true
        ui$.url.set(home)
        openInPlayer(url)
        return
      }
      ui$.url.set(url)
      return
    }
    ui$.url.set(home)
  }, [])

  useEffect(() => {
    auth$.plan.set(me?.plan)
    let lastRunAt = 0
    const runSync = () => {
      lastRunAt = Date.now()
      void syncSupabase().catch((error) => {
        logger.error('syncSupabase failed', error)
      })
    }

    if (userId && me?.plan && me.plan !== 'free' && FORK.syncEnabled) {
      runSync()
      const timer = setInterval(
        () => runSync(),
        5 * 60 * 1000, // 5 minutes
      )
      // Coming back to the app is when another device's changes are most likely waiting.
      const appState = AppState.addEventListener('change', (state) => {
        if (state === 'active' && Date.now() - lastRunAt >= RETURN_SYNC_THROTTLE_MS) runSync()
      })
      return () => {
        clearInterval(timer)
        appState.remove()
      }
    }
  }, [me?.plan, userId])

  const onMessage = useCallback(
    async (type: string, data: any, source: 'browse' | 'player' = 'browse') => {
      // Preloading home is infrastructure, not playback: its previews and
      // redirects must not update history, advance the queue, or open a page.
      if (
        source === 'player' &&
        !ui$.playerUrl.get() &&
        !['onload', 'play-state', '[content]', '[kotlin]', 'log'].includes(type)
      )
        return
      // The hidden webview keeps running; its chrome events would fight the
      // page the user is actually looking at.
      const isForeground = !splitWatchView || source === (ui$.playerMode.get() === 'full' ? 'player' : 'browse')
      switch (type) {
        case '[content]':
        case '[kotlin]':
        case 'log':
          console.log(type, data)
          if (data.msg === 'YoutubeDL initialized successfully') {
            showToast(data.msg)
          } else if (typeof data.msg === 'string' && data.msg.startsWith('YoutubeDL initialization failed')) {
            showToast(data.msg)
          }
          break
        case 'scroll':
          if (!isForeground) break
          onScroll({ dy: data.dy, y: data.y, autoHideHeader, hideToolbarWhenScrolled })
          break
        case 'header-double-tap':
          if (!isForeground) break
          if (isAndroid && doubleTapToToggleHeader) {
            ui$.headerShown.set(!ui$.headerShown.get())
          }
          break
        case 'translate-block':
          if (!isWeb && translateComments && translationTargetLanguage && typeof data?.text === 'string') {
            ui$.translation.set({
              id: String(data.id || Date.now()),
              text: data.text,
              targetLanguage: translationTargetLanguage,
              x: Number(data.x) || 16,
              y: Number(data.y) || 96,
            })
          }
          break
        case 'open-watch':
          // A video link tapped in the browsing webview: the player takes it.
          if (isSplitWatchEnabled() && typeof data?.url === 'string' && isWatchUrl(data.url)) {
            openInPlayer(data.url)
          }
          break
        case 'open-page':
          // A link out of the video -- a channel, a playlist, search. The
          // browsing webview takes over and the player keeps playing behind it.
          if (typeof data?.url === 'string' && data.url) {
            openInBrowse(data.url)
          }
          break
        case 'onload':
          if (source === 'browse') {
            // A banner about the previous page's feed has no business on the
            // page that just loaded; the content script reports again in a second.
            resetFeedGate()
          }
          const webview = (source === 'player' ? playerRef.current : nativeRef.current) || ui$.webview.get()
          if (!isWeb) {
            // Desktop restores the last playing video through the tab url, so
            // this fallback is only for Android (and only fires when the
            // startup url above could not resolve the position).
            if (source !== 'player' || ui$.playerUrl.get()) {
              restoreLastPlaying(webview)
            }
            toggleShorts(hideShorts)
            syncUserStylesToWebview()
            syncBlocklistToWebview()
            syncSettingsToWebview()
          }
          break
        case 'add-queue':
          queue$.addBookmark(data)
          showToast(`Added to queue`)
          break
        case 'star':
          bookmarks$.addBookmark(newBookmark(data))
          showToast(`Saved to bookmarks`)
          break
        case 'progress': {
          // Straight from the page, so nothing here is trusted: a missing
          // duration would render the progress bar at NaN%, and an entry with
          // no video id cannot be deduped or resumed at all.
          const current = Number(data?.current)
          const duration = Number(data?.duration)
          if (!data?.videoId || !data?.url || !Number.isFinite(current) || current < 0) {
            break
          }
          history$.addHistory({
            videoId: String(data.videoId),
            url: String(data.url),
            // Kept off the payload when empty so a tick that could not read
            // them leaves what the entry already had.
            ...(data.title ? { title: String(data.title) } : {}),
            ...(data.thumbnail ? { thumbnail: String(data.thumbnail) } : {}),
            current,
            duration: Number.isFinite(duration) && duration > 0 ? duration : 0,
          })
          break
        }
        case 'playback':
          // Desktop only; the main process holds the Discord connection.
          if (isWeb && settings$.discordPresence.peek()) {
            void mainClient.setDiscordPlayback(data)
          }
          break
        case 'feed-gate':
          // content/feed-gate.ts: what is standing in front of the feed.
          if (source === 'browse') {
            setFeedGate(data || {})
          }
          break
        case 'play-state':
          if (source === 'player') {
            setPlayerPlaying(Boolean(ui$.playerUrl.get() && data?.playing))
            if (data?.playing) {
              // The media notification needs POST_NOTIFICATIONS on Android 13+.
              // Asked here, the first time something is actually playing, rather
              // than as the app's first dialog over an empty feed.
              void requestNotificationPermissionForPlayback()
            }
          }
          break
        case 'playback-rate':
          if (typeof data?.playbackRate == 'number' && Number.isFinite(data.playbackRate)) {
            settings$.playbackRate.set(data.playbackRate)
          }
          break
        case 'playback-quality':
          if (typeof data?.playbackQuality == 'string') {
            settings$.playbackQuality.set(data.playbackQuality)
          }
          break
        case 'playback-next':
        case 'playback-end': {
          const manualNext = type === 'playback-next'
          const endedUrl =
            manualNext && typeof data?.url === 'string'
              ? data.url
              : source === 'player'
                ? ui$.playerPageUrl.get() || currentPageUrl
                : currentPageUrl
          const hasPlaylistParam = endedUrl.includes('list=')
          if (manualNext || !hasPlaylistParam) {
            const nextUrl = advanceQueue(endedUrl, { manual: manualNext, ytMusic: data?.ytMusic === true })
            if (nextUrl) {
              if (isWeb) {
                tabs$.updateTabUrl(nextUrl)
              } else if (splitWatchView && isWatchUrl(nextUrl)) {
                // Keep the player's current presentation when advancing the queue.
                openInPlayer(nextUrl, { keepMode: source === 'player' })
              } else {
                updateUrl(nextUrl)
              }
            } else if (manualNext) {
              // Skip in the page directly: NouTube.next() would bridge back here.
              const ref = source === 'player' ? playerRef.current : nativeRef.current
              ref?.executeJavaScript('NouTube.skipToNext()')
            }
          }
          break
        }
        case 'embed':
          ui$.embedVideoId.set(data)
          break
        case 'video-context': {
          // Emitted by content/video-context.ts after a long press on a row.
          if (typeof data?.url !== 'string' || !data.url) {
            break
          }
          setVideoContext({ url: String(data.url), title: typeof data.title === 'string' ? data.title : '' })
          break
        }
        case 'download':
          ui$.toolsModalUrl.set(data.url)
          ui$.toolsModalOpen.set(true)
          break
        case 'paste':
          openPastedUrl(data)
          break
        case 'load-error':
          // Recorded against the webview that raised it rather than dropped
          // when it is out of sight, so it is there if the user comes back to
          // that view -- only the foreground one is rendered.
          setLoadError(source, {
            url: data?.url || '',
            description: data?.description,
            canReload: data?.canReload !== false,
          })
          break
        case 'load-error-cleared':
          setLoadError(source, null)
          break
        case 'yt-music-desktop':
          // The page asked for the music site's desktop layout; with music
          // switched off there is no such page to ask for.
          if (settings$.hideYTMusic.get()) break
          if (settings$.desktopMode.get()) break
          settings$.desktopMode.set(true)
          if (isWeb) {
            tabs$.updateTabUrl('https://music.youtube.com')
          } else {
            ui$.url.set('https://music.youtube.com')
          }
          break
      }
    },
    [
      autoHideHeader,
      doubleTapToToggleHeader,
      translateComments,
      translationTargetLanguage,
      hideShorts,
      hideToolbarWhenScrolled,
      syncSettingsToWebview,
      syncBlocklistToWebview,
      syncUserStylesToWebview,
      toggleShorts,
      currentPageUrl,
      splitWatchView,
    ],
  )

  const onNativeMessage = async (e: { nativeEvent: { payload: string } }) => {
    const { payload } = e.nativeEvent
    const { type, data } = typeof payload == 'string' ? JSON.parse(payload) : payload
    onMessage(type, data, 'browse')
  }

  // The idle slot is a loaded page, not the page on screen. Its feed-gate
  // reports, progress ticks and load events all describe something nobody can
  // see, so only its address is recorded -- everything else is dropped.
  const onSlotMessage = (slot: BrowseSlot) => async (e: { nativeEvent: { payload: string } }) => {
    if (browseSwap$.active.peek() !== slot) {
      return
    }
    await onNativeMessage(e)
  }

  const onSlotLoad = (slot: BrowseSlot) => async (e: { nativeEvent: any }) => {
    noteLoad(slot, e?.nativeEvent?.url)
    if (browseSwap$.active.peek() !== slot) {
      return
    }
    await onLoad(e)
  }

  const onPlayerMessage = async (e: { nativeEvent: { payload: string } }) => {
    const { payload } = e.nativeEvent
    const { type, data } = typeof payload == 'string' ? JSON.parse(payload) : payload
    onMessage(type, data, 'player')
  }

  useEffect(() => {
    if (settings$.hideMixPlaylist.get() && !userStyles$.builtins['hide-mix-playlist'].enabled.get()) {
      userStyles$.setBuiltinEnabled('hide-mix-playlist', true)
    }
    if (settings$.hideShortsInNavbar.get() && !userStyles$.builtins['hide-shorts-navbar'].enabled.get()) {
      userStyles$.setBuiltinEnabled('hide-shorts-navbar', true)
    }
  }, [])

  useEffect(() => {
    const webview = nativeRef.current
    if (webview) {
      bindBrowseWebview(webview)
      const url = ui$.url.get()
      // A link can arrive before this view mounts. The URL observer sends
      // watch links to the player, so the browsing view needs Home underneath.
      const browseUrl = isSplitWatchEnabled() && isWatchUrl(url) ? 'https://m.youtube.com/' : url
      noteLoad(browseSwap$.active.peek(), browseUrl)
      ;(async () => {
        try {
          const location = await webview.executeJavaScript('document.location.href')
          if (location == 'about:blank') {
            webview.loadUrl(watchLoadUrl(browseUrl))
          }
        } catch {
          webview.loadUrl(watchLoadUrl(browseUrl))
        }
      })()
    }
  }, [nativeRef])

  useObserveEffect(ui$.url, ({ value }) => {
    if (isWeb || !value) {
      return
    }
    // The other slot already holds this page: the switch was a flip, and
    // navigating now would load it a second time.
    if (consumeSwap(value)) {
      return
    }
    if (skipFirstUrlObserve.current) {
      skipFirstUrlObserve.current = false
      return
    }
    try {
      if (new URL(value).pathname != '/' && !hasRestored()) {
        markRestored()
      }
    } catch {}
    if (isSplitWatchEnabled() && isWatchUrl(value)) {
      openInPlayer(value)
      return
    }
    if (isSplitWatchEnabled()) {
      // Anything that is not a video belongs to the browsing webview, so it
      // comes back to the front -- the player keeps playing behind it.
      openInBrowse(value)
      return
    }
    nativeRef.current?.loadUrl(watchLoadUrl(value))
  })

  // The player webview is mounted for the whole session once the split is on,
  // not created on the first video: building a WebView and its renderer is a
  // visible chunk of how long that first video takes to appear. It preloads
  // YouTube's home page at startup, and again whenever a video is closed.
  // Registering it hands over any video that was asked for before it attached.
  useEffect(() => {
    if (isWeb) {
      return
    }
    // Only registered here. Turning the split off has to tear the video down
    // first, and that runs in the effect below -- clearing the reference now
    // would leave it with nothing to pause or empty, and a video playing on
    // with no way to reach it.
    if (!splitWatchView) {
      return
    }
    setPlayerWebview(playerRef.current)
    warmPlayerWebview()
  }, [splitWatchView])

  // Two webviews, one media session: whichever view holds the video owns the
  // notification and the system media controls (see NouService.initialize).
  // The browsing slot on screen is part of that owner: a home flip hands the
  // session to the other page without touching the video, so the claim has to
  // follow the slot too -- keyed on `playerUrl` alone, flipping homes left the
  // notification driving the page that had just gone off screen.
  useEffect(() => {
    if (isWeb) {
      return
    }
    const browseView = swapActive === 'b' ? nativeBRef.current : nativeARef.current
    const owner = playerUrl ? playerRef.current : browseView
    if (owner) {
      // Retried while the view comes up: turning the split on while a video is
      // open mounts the player webview and claims for it in the same commit,
      // and a claim that lands before the native view exists leaves the
      // notification and the system media controls on the browsing webview.
      retryNativeViewCall(
        () => owner.claimMediaSession?.(),
        () => (ui$.playerUrl.get() ? playerRef.current : nativeRef.current) !== owner,
      )
    }
    syncBrowseMute()
  }, [playerUrl, swapActive])

  useEffect(() => {
    syncForegroundWebview()
  }, [playerMode])

  // The player's error belongs to the video that failed. A new one starting --
  // or the player being torn down, which destroys the webview that raised it --
  // leaves nothing to clear it: the replacement view starts out with no error
  // to report cleared, so a stale one would cover every video after it.
  useEffect(() => {
    setLoadError('player', null)
  }, [playerUrl, splitWatchView, setLoadError])

  // Turning the split on while a video is open moves it into the player and
  // sends the browsing webview back to a page it owns.
  const previousSplitWatchView = useRef(splitWatchView)
  useEffect(() => {
    if (previousSplitWatchView.current === splitWatchView) return
    previousSplitWatchView.current = splitWatchView
    if (isWeb || !isAndroid) {
      return
    }
    if (!splitWatchView) {
      const url = ui$.playerPageUrl.get() || ui$.playerUrl.get() || ui$.browsePageUrl.get() || ui$.pageUrl.get()
      closePlayer()
      setPlayerWebview(null)
      // Reload even if no video was opened, removing the page's split handlers.
      nativeRef.current?.loadUrl(watchLoadUrl(url || 'https://m.youtube.com/'))
      return
    }
    const url = ui$.pageUrl.get() || ui$.browsePageUrl.get()
    if (isWatchUrl(url)) {
      openInPlayer(url)
    }
    // The role only reaches the page on its next load (see scriptOnStart).
    nativeRef.current?.loadUrl(settings$.isYTMusic.peek() ? 'https://music.youtube.com/' : 'https://m.youtube.com/')
  }, [splitWatchView, nativeRef])

  useObserveEffect(settings$.hideShorts, ({ value }) => toggleShorts(value))
  useObserveEffect(settings$.sponsorBlock, () => syncSettingsToWebview())
  useObserveEffect(settings$.blockAds, () => syncSettingsToWebview())
  useObserveEffect(settings$.playbackRate, () => syncSettingsToWebview())
  useObserveEffect(settings$.playbackQuality, () => syncSettingsToWebview())
  useObserveEffect(settings$.disableAutoplay, () => syncSettingsToWebview())
  useObserveEffect(settings$.miniPlayer, () => syncSettingsToWebview())
  useObserveEffect(settings$.pictureInPicture, () => syncSettingsToWebview())
  useObserveEffect(settings$.showDislikes, () => syncSettingsToWebview())
  useObserveEffect(settings$.showOriginalVideoTitle, () => syncSettingsToWebview())
  useObserveEffect(settings$.doubleTapToToggleHeader, () => syncSettingsToWebview())
  useObserveEffect(settings$.translateComments, () => syncSettingsToWebview())
  useObserveEffect(settings$.translationTargetLanguage, () => syncSettingsToWebview())
  useObserveEffect(settings$.useSystemCaptionStyle, () => syncSettingsToWebview())

  // Track whether Android runs us on a desktop-class screen. The manual
  // desktop-site override only lasts for one such session, so drop it whenever
  // the mode flips.
  useEffect(() => {
    const apply = (systemDesktopMode: boolean) => {
      if (ui$.systemDesktopMode.get() == systemDesktopMode) {
        return
      }
      ui$.systemDesktopMode.set(systemDesktopMode)
      ui$.desktopModeOverride.set(undefined)
    }
    const subscription = addSystemDesktopModeListener(apply)
    // Subscribe first, then re-read: the native side only emits on a change, so
    // a display swap between the seed above and this line would otherwise leave
    // JS on the stale mode until the next real transition.
    apply(getSystemDesktopMode())
    return () => subscription?.remove?.()
  }, [])

  // In Picture-in-Picture the window is barely wider than the video, so the
  // toolbar and every overlay step aside and let the webview have all of it.
  useEffect(() => {
    const subscription = addPictureInPictureListener((active) => ui$.pictureInPicture.set(active))
    return () => subscription?.remove?.()
  }, [])

  // The webview applies a new user agent on the next load, so every change to
  // it -- desktop mode, the desktop-site toggle, a custom agent -- needs a
  // reload once the prop has been handed over. The desktop shell loads tabs
  // through the webview itself (desktop-tab-view.tsx), which reloads on its
  // own, and the agent there starts empty: reloading on the first render would
  // only throw the page away.
  const previousUserAgentRef = useRef(userAgent)
  useEffect(() => {
    if (isWeb || previousUserAgentRef.current == userAgent) {
      return
    }
    previousUserAgentRef.current = userAgent
    // Fire and forget: the native call rejects if the view is between mounts,
    // and the fresh view loads with the new agent anyway.
    try {
      void getNoutube()
        ?.executeJavaScript?.('document.location.reload()')
        ?.catch?.(() => undefined)
    } catch {}
  }, [userAgent, getNoutube])

  // Changing the preferences in Android Settings has to reach the open webview
  // without a reload.
  useEffect(() => {
    const subscription = addSystemCaptionStyleListener(() => {
      if (settings$.useSystemCaptionStyle.get()) {
        syncSettingsToWebview()
      }
    })
    return () => subscription?.remove?.()
  }, [syncSettingsToWebview])

  useObserveEffect(settings$.preferH264, ({ previous }) => {
    if (previous === undefined) return
    const native = nativeRef.current
    if (native) {
      native.executeJavaScript('document.location.reload()')
    }
  })
  useObserveEffect(settings$.clickbaitThumbnail, ({ previous }) => {
    if (previous === undefined) return
    const native = nativeRef.current
    if (native) {
      native.executeJavaScript('document.location.reload()')
    }
  })
  useObserveEffect(userStyles$, () => syncUserStylesToWebview())
  useObserveEffect(settings$.accent, () => syncUserStylesToWebview())
  useObserveEffect(settings$.glassTheme, () => syncUserStylesToWebview())
  useObserveEffect(settings$.reduceEffects, () => syncUserStylesToWebview())
  useObserveEffect(blocklist$, () => syncBlocklistToWebview())

  const syncProxyToSession = useCallback(() => {
    if (!isWeb) return
    const settings = settings$.get()
    void mainClient
      .setProxy({
        enabled: settings.proxyEnabled,
        type: settings.proxyType,
        host: settings.proxyHost,
        port: settings.proxyPort,
        username: settings.proxyUsername,
        password: settings.proxyPassword,
      })
      .catch(() => showToast(t('settings.proxy.applyFailed')))
  }, [])

  useEffect(() => {
    syncProxyToSession()
  }, [syncProxyToSession])

  useObserveEffect(settings$.discordPresence, ({ value }) => {
    if (isWeb) {
      void mainClient.setDiscordPresence(Boolean(value))
    }
  })

  useObserveEffect(settings$.proxyEnabled, ({ previous }) => {
    if (previous === undefined) return
    syncProxyToSession()
  })
  useObserveEffect(settings$.proxyType, ({ previous }) => {
    if (previous === undefined) return
    syncProxyToSession()
  })
  useObserveEffect(settings$.proxyHost, ({ previous }) => {
    if (previous === undefined) return
    syncProxyToSession()
  })
  useObserveEffect(settings$.proxyPort, ({ previous }) => {
    if (previous === undefined) return
    syncProxyToSession()
  })

  useObserveEffect(settings$.proxyUsername, ({ previous }) => {
    if (previous === undefined) return
    syncProxyToSession()
  })
  useObserveEffect(settings$.proxyPassword, ({ previous }) => {
    if (previous === undefined) return
    syncProxyToSession()
  })

  // Opening a queue video makes it the resume point, so finishing an unrelated
  // video later continues the queue there instead of from its first entry.
  const playingPageUrl = splitWatchView && playerUrl ? playerPageUrl || playerUrl : currentPageUrl
  useEffect(() => {
    trackQueuePlaying(playingPageUrl)
  }, [playingPageUrl])

  const onLoad = async (e: { nativeEvent: any }) => {
    ui$.switchingPage.set(false)
    ui$.translation.set(null)
    if (splitWatchView) {
      setSplitPageUrl('browse', e.nativeEvent.url)
      return
    }
    setPageUrl(e.nativeEvent.url)
  }

  const onPlayerLoad = async (e: { nativeEvent: any }) => {
    if (ui$.playerUrl.get()) {
      ui$.translation.set(null)
    }
    setSplitPageUrl('player', e.nativeEvent.url)
    // The load started the page over, so the mini presentation is gone with it.
    reapplyPlayerMode()
  }

  const togglePlayerPlaying = () => {
    const playing = playerPlaying
    setPlayerPlaying(!playing)
    void playerRef.current
      ?.executeJavaScript(playing ? 'window.NouTube?.pause?.()' : 'window.NouTube?.play?.()')
      ?.catch?.(() => undefined)
  }

  // Built once and handed to whichever wrapper is showing, so React keeps the
  // same native view across a mode change instead of remounting it.
  const playerView = (
    <>
      <GoogleLoginNotice url={playerPageUrl || playerUrl || ''} />
      <NouTubeView
        ref={playerRef}
        style={{
          flex: 1,
        }}
        useragent={userAgent}
        pullToRefreshEnabled={false}
        textZoom={defaultZoom}
        scriptOnStart={playerStartScript}
        userScriptsOnStart={userScriptsOnStart}
        onLoad={onPlayerLoad}
        onMessage={onPlayerMessage}
      />
    </>
  )

  return (
    <>
      <View
        className={clsx(
          'flex-1 h-full overflow-hidden',
          isWeb && 'lg:flex-row',
          headerPosition === 'bottom' && 'flex-col-reverse',
        )}
      >
        {nIf(!pictureInPicture, <NouHeader getNoutube={getNoutube} />)}
        {nIf(isWeb, <SettingsModal />)}
        {isWeb ? (
          <View className="relative flex-1 min-h-0">
            {(blocklistSynced ? tabs : []).map((tab, index) => (
              <DesktopTabView
                key={tab.id}
                tab={tab}
                index={index}
                isActive={index === activeTabIndex}
                contentJs={contentJs}
                userAgent={userAgent}
                onMessage={onMessage}
                buildPrelude={buildPrelude}
              />
            ))}
          </View>
        ) : (
          <WebviewContainer headerPosition={headerPosition} nativeHeaderInset={nativeHeaderInset}>
            <GoogleLoginNotice url={splitWatchView ? browsePageUrl : currentPageUrl} />
            <FeedGateNotice
              onConsent={(choice) =>
                // The consent buttons are the page's; the shell only locates them.
                executeQuietly(
                  nativeRef.current as unknown as Parameters<typeof executeQuietly>[0],
                  `window.NouTube?.chooseConsent?.('${choice}')`,
                )
              }
            />
            <KeepWatchingShelf />
            <Animated.View
              style={{
                flex: 1,
                opacity: swapFade,
                transform: [
                  {
                    translateY: swapFade.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }),
                  },
                ],
              }}
              pointerEvents={playerFull ? 'none' : 'auto'}
            >
              {nIf(
                mountA,
                <View style={{ flex: 1, display: swapActive === 'a' ? 'flex' : 'none' }}>
                  <NouTubeView
                    ref={nativeARef}
                    style={{ flex: 1 }}
                    useragent={userAgent}
                    pullToRefreshEnabled={pullToRefreshEnabled}
                    textZoom={defaultZoom}
                    scriptOnStart={browseScript}
                    userScriptsOnStart={userScriptsOnStart}
                    // The idle slot stays mounted so a home switch is free, but
                    // a page nobody is looking at does not need its renderer
                    // held at important priority (NouTubeView.setBackgrounded).
                    backgrounded={swapActive !== 'a'}
                    onLoad={onSlotLoad('a')}
                    onMessage={onSlotMessage('a')}
                  />
                </View>,
              )}
              {nIf(
                mountB,
                <View style={{ flex: 1, display: swapActive === 'b' ? 'flex' : 'none' }}>
                  <NouTubeView
                    ref={nativeBRef}
                    style={{ flex: 1 }}
                    useragent={userAgent}
                    pullToRefreshEnabled={pullToRefreshEnabled}
                    textZoom={defaultZoom}
                    scriptOnStart={browseScript}
                    userScriptsOnStart={userScriptsOnStart}
                    backgrounded={swapActive !== 'b'}
                    onLoad={onSlotLoad('b')}
                    onMessage={onSlotMessage('b')}
                  />
                </View>,
              )}
            </Animated.View>
            {/* Covers the browse view while a navigation it asked for has not
                committed yet -- the home switch being the long one. Above the
                browse webview, below the player and the error page. */}
            <PageSwitchOverlay />
            {/* What the queue will play next, while a watch page is open. Only
                on a video: on the feed there is no "next" to name, and the
                queue modal is one tap away in the header. */}
            <UpNextBar pageUrl={splitWatchView ? browsePageUrl : currentPageUrl} />
            {/* One player webview in three presentations -- covering the app,
                shrunk into the mini player, or waiting offscreen. It is never
                unmounted between them, which is what keeps the video playing
                and makes going back to it free. Even offscreen it stays
                mounted: a detached view would read as a backgrounded app to the
                playback guard (see NouTubeView.onWindowVisibilityChanged). */}
            {nIf(
              splitWatchView,
              <PlayerFrame
                mode={playerUrl ? playerMode : 'hidden'}
                playing={playerPlaying}
                onTogglePlay={togglePlayerPlaying}
              >
                {playerView}
              </PlayerFrame>,
            )}
            {nIf(
              loadError && !pictureInPicture,
              // Above the player, which covers everything below it while shown.
              <View style={[StyleSheet.absoluteFill, { zIndex: 2 }]} pointerEvents="box-none">
                <PageLoadError
                  description={loadError?.description}
                  onRetry={() => {
                    // A failed post cannot be replayed through loadUrl, so fall back to the
                    // page the app last navigated to instead of re-requesting it as a GET --
                    // the one belonging to the view that failed, not ui$.url, which in the
                    // split tracks the browsing side.
                    const errored = splitWatchView && playerFull ? 'player' : 'browse'
                    const fallback = splitWatchView
                      ? (errored === 'player' ? ui$.playerPageUrl.get() : ui$.browsePageUrl.get()) || ui$.url.get()
                      : ui$.url.get()
                    const url = (loadError?.canReload && loadError.url) || fallback
                    setLoadError(errored, null)
                    const view = playerFull ? playerRef.current : nativeRef.current
                    view?.loadUrl(watchLoadUrl(url))
                  }}
                />
              </View>,
            )}
          </WebviewContainer>
        )}
        {nIf(
          embedVideoId,
          <EmbedVideoModal
            videoId={embedVideoId}
            scriptOnStart={embedStartScript}
            // Only the native view injects these; on web the props land on a
            // <webview> element as attributes.
            userScriptsOnStart={isWeb ? undefined : userScriptsOnStart}
            onClose={() => ui$.embedVideoId.set('')}
          />,
        )}
        <RowActionSheet
          open={videoContext !== null}
          onClose={() => setVideoContext(null)}
          title={videoContext?.title}
          items={videoContextItems}
        />
      </View>
    </>
  )
}

/*
 * What a long press on a feed row offers. Each action already existed behind
 * the row's kebab button; this is the same list under the bigger target, plus
 * the copy-link the native context menu used to be the only source of. The
 * icons are the ones that menu drew, so the sheet is what the press was always
 * meant to show rather than a second, plainer menu appearing under it.
 */
function buildVideoContextItems(video: { url: string; title: string }, iconColor: string): Item[] {
  const icon = (name: ComponentProps<typeof MaterialIcons>['name']) => (
    <MaterialIcons name={name} size={18} color={iconColor} />
  )
  const asBookmark = () => newBookmark({ url: video.url, title: video.title })
  return [
    {
      label: t('menus.download', 'Download'),
      icon: icon('download'),
      handler: () => {
        ui$.toolsModalUrl.set(video.url)
        ui$.toolsModalOpen.set(true)
      },
    },
    {
      label: t('menus.addToQueue', 'Add to queue'),
      icon: icon('playlist-add'),
      handler: () => {
        queue$.addBookmark(asBookmark())
        showToast(t('menus.addedToQueue', 'Added to queue'))
      },
    },
    {
      label: t('menus.star', 'Star'),
      icon: icon('star-outline'),
      handler: () => {
        bookmarks$.addBookmark(asBookmark())
        showToast(t('menus.savedToBookmarks', 'Saved to bookmarks'))
      },
    },
    {
      label: t('menus.copyLink', 'Copy link'),
      icon: icon('link'),
      handler: () => {
        void setStringAsync(video.url)
        showToast(t('menus.copiedLink', 'Link copied'))
      },
    },
    {
      label: t('menus.share', 'Share'),
      icon: icon('share'),
      handler: () => share(video.url),
    },
  ]
}
