import { event, observable } from '@legendapp/state'
import type { Folder } from './folders'
import type { Bookmark } from './bookmarks'
import { unnormalizeUrl } from '@/lib/url'
import { isAndroid, isWeb } from '@/lib/utils'
import { settings$ } from './settings'
import { mainClient } from '@/lib/main-client'
import { tabs$ } from './tabs'
import { homeOfUrl, takeWarm } from './browse-swap'
import { navigationUrl } from '@/lib/yt-music'

// Number of BaseModal sheets currently open. Toasts have to know this: sheets
// render in their own native window, so the app-level toast host is both
// invisible and unreachable behind them, and the sheet renders its own copy.
export const openModalCount$ = observable(0)

interface Store {
  url: string
  pageUrl: string

  // Set while a navigation the app asked for is still on its way (home switch,
  // a link sent through updateUrl). The webview keeps painting the old page
  // until the new document commits, which on a slow site reads as a dead tap,
  // so the browse view dims and shows a spinner until the first onLoad.
  switchingPage: boolean

  // Split watch view (Android, opt-in): /watch runs in a second webview that
  // sits on top of the browsing one, so leaving a video keeps the feed exactly
  // where it was and playback survives the trip (see lib/split-view.ts).
  //
  // playerMode is how that second webview is presented: covering the app,
  // shrunk into the corner as the mini player, or out of the way entirely. It
  // is the same live page in all three, so switching never reloads anything.
  playerUrl: string
  playerMode: 'full' | 'mini' | 'hidden'
  browsePageUrl: string
  playerPageUrl: string

  // header
  headerHeight: number
  headerShown: boolean

  // Android Picture-in-Picture: the app chrome steps aside while the system
  // pins the window to the video (see lib/picture-in-picture.ts).
  pictureInPicture: boolean

  // desktop mode: whether Android runs us on a desktop-class screen, plus the
  // manual desktop-site choice made while it lasts. Both are session state --
  // leaving desktop mode clears the override and the persisted settings apply
  // again.
  systemDesktopMode: boolean
  desktopModeOverride: boolean | undefined

  // modals
  bookmarkModalBookmark: Bookmark | undefined
  bookmarkModalMode: 'default' | 'feed'
  moveBookmarkModalBookmark: Bookmark | undefined
  embedVideoId: string
  feedModalOpen: boolean
  folderModalFolder: Folder | undefined
  historyModalOpen: boolean
  libraryModalOpen: boolean
  libraryModalTab: string
  queueModalOpen: boolean
  settingsModalOpen: boolean
  /* The page Settings opens on. Null means the root: a long press on the header
   * asks for the appearance page, which is where the toolbar is edited. */
  settingsModalPage: string | null
  sleepTimerModalOpen: boolean
  playbackSpeedModalOpen: boolean
  playbackQualityModalOpen: boolean
  urlModalOpen: boolean
  shortcutsModalOpen: boolean
  urlModalUrl: string
  cookieModalOpen: boolean
  // Session only: the sign-in banner comes back on the next launch.
  googleLoginNoticeDismissed: boolean
  userAgentModalOpen: boolean
  toolsModalOpen: boolean
  toolsModalUrl: string
  shareModalUrls: { pageUrl: string; videoUrl: string } | null

  translation: {
    id: string
    text: string
    targetLanguage: string
    x: number
    y: number
  } | null

  // webview
  webview: any
}

export const ui$ = observable<Store>({
  url: '',
  pageUrl: '',
  switchingPage: false,

  playerUrl: '',
  playerMode: 'hidden',
  browsePageUrl: '',
  playerPageUrl: '',

  // header
  headerHeight: 0,
  headerShown: true,

  pictureInPicture: false,

  systemDesktopMode: false,
  desktopModeOverride: undefined,

  // modals
  bookmarkModalBookmark: undefined,
  bookmarkModalMode: 'default',
  moveBookmarkModalBookmark: undefined,
  embedVideoId: '',
  feedModalOpen: false,
  folderModalFolder: undefined,
  historyModalOpen: false,
  libraryModalOpen: false,
  libraryModalTab: '',
  queueModalOpen: false,
  settingsModalOpen: false,
  settingsModalPage: null,
  sleepTimerModalOpen: false,
  playbackSpeedModalOpen: false,
  playbackQualityModalOpen: false,
  urlModalOpen: false,
  shortcutsModalOpen: false,
  urlModalUrl: '',
  cookieModalOpen: false,
  googleLoginNoticeDismissed: false,
  userAgentModalOpen: false,
  toolsModalOpen: false,
  toolsModalUrl: '',
  shareModalUrls: null,

  translation: null,

  // webview
  webview: undefined,
})

/*
 * The home switcher. YouTube Music spends about four times as long as the video
 * site building its own page (measured: 1.8 s vs 0.45 s to document complete),
 * and every switch paid that again, because the loaded page was thrown away
 * first. When the idle browsing slot already holds the destination -- see
 * states/browse-swap.ts -- the switch is a flip between two live pages and
 * there is nothing to wait for.
 */
export function switchHome(url: string) {
  url = navigationUrl(url)
  const home = homeOfUrl(url)
  if (isWeb || !home) {
    updateUrl(url)
    return
  }
  ui$.webview.get()?.executeJavaScript?.('NouTube.pause()')
  const next = unnormalizeUrl(url)
  if (!takeWarm(home, next)) {
    updateUrl(url)
    return
  }
  ui$.switchingPage.set(false)
  // The destination page loaded while it was in the idle slot, so its own
  // onLoad was ignored: the address it is showing has to be set here.
  ui$.url.set(next)
  ui$.pageUrl.set(next)
  settings$.home.set(home)
}

export function updateUrl(url: string, options: { newTab?: boolean } = {}) {
  // With YouTube Music switched off this is where a music link becomes a video
  // site one, before anything is loaded or any tab is touched.
  url = navigationUrl(url)
  // The old page stays on screen until the new one commits -- a several-second
  // wait when the destination is Youtube Music. Flag it here so the browse view
  // can dim instead of looking like the tap was ignored; the first onLoad for
  // the new document clears it.
  ui$.switchingPage.set(true)
  if (isWeb) {
    // The web build swaps tabs in place; there is no native document commit to
    // wait for, and no overlay in that tree to clear it.
    ui$.switchingPage.set(false)
    const webview = ui$.webview.get()
    webview?.executeJavaScript?.('NouTube.pause()')
    if (options.newTab) {
      tabs$.openTab(unnormalizeUrl(url))
    } else {
      tabs$.updateTabUrl(unnormalizeUrl(url))
    }
    return
  }

  const webview = ui$.webview.get()
  // In the split watch view the player is its own webview, so a page opened
  // here never replaces what is playing -- pausing it would be a surprise.
  if (!(isAndroid && settings$.miniPlayer.get())) {
    // workaround for beforeunload https://github.com/electron/electron/issues/43314#issuecomment-2399072938
    webview?.executeJavaScript('NouTube.pause()')
  }
  ui$.url.set('')
  ui$.url.set(unnormalizeUrl(url))
}

export const onClearData$ = event()

onClearData$.on(async () => {
  const webview = ui$.webview.get()
  if (!webview) {
    return
  }
  if (isWeb) {
    mainClient.clearData()
    webview.executeJavaScript('document.location.reload()')
  } else {
    webview.clearData()
  }
})
