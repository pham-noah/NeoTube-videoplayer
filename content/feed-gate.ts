import { emit } from './utils'

/*
 * YouTube's two walls in front of a feed, reported to the shell so it can say
 * what is happening in words rather than leaving an empty page.
 *
 * A fresh install lands on YouTube's cookie sheet, which is a webview dialog
 * that swallows its own taps and says nothing the app can read. Declining it
 * leaves the home feed empty -- also indistinguishable, from the outside, from a
 * page that failed to load. Both look like "the app is broken", so the shell gets
 * a plain description of which one it is looking at.
 *
 * The third state is the one that used to be guessed at. A signed-out shell gets
 * an empty home page carrying YouTube's own "your watch history is off" card, so
 * a viewer with a full history sat in front of a note telling them to turn
 * history on. Whether the page holds an account is decided here, from the page's
 * own parts, and handed over with the emptiness.
 */

const CONSENT_SELECTORS = [
  'ytd-consent-bump-v2-renderer',
  'yt-consent-bump-v2-renderer',
  'ytm-consent-bump-v2-renderer',
  '.consent-bump-v2-lightbox',
]

const FEED_ITEM_SELECTORS = [
  'ytd-rich-item-renderer',
  'ytd-rich-grid-row',
  'ytm-video-with-context-renderer',
  'ytd-video-renderer',
  'ytm-rich-item-renderer',
  'ytd-grid-video-renderer',
  'ytd-playlist-renderer',
  'ytm-compact-video-renderer',
  'ytm-video-card-renderer',
  'yt-lockup-view-model',
  // Music shelves: the music home is a feed page by pathname, and it draws none
  // of the renderers above -- it was reading as empty while full of shelves.
  'ytmusic-shelf-renderer',
  'ytmusic-carousel-shelf-renderer',
  'ytmusic-two-row-item-renderer',
  'ytmusic-responsive-list-item-renderer',
  'ytmusic-card-shelf-renderer',
]

/* Proof that the page holds an account: the topbar menu is replaced by the
 * viewer's avatar. Nothing else is taken as proof, so an unknown page reports
 * unknown instead of guessing. */
const SIGNED_IN_SELECTORS = ['#avatar-btn', 'ytm-mobile-topbar-renderer #avatar-btn', '.yt-spec-avatar-shape']

/* Proof that it does not: the same topbar offers a way in. */
const SIGNED_OUT_SELECTORS = [
  'ytm-mobile-topbar-renderer a[href*="accounts.google.com"]',
  'a[href*="accounts.google.com/ServiceLogin"]',
  'a[href*="accounts.google.com/signin"]',
]

/* YouTube's own card above an empty home feed, saying history is off. */
const HISTORY_NUDGE_SELECTORS = ['ytm-feed-nudge-renderer', 'ytd-feed-nudge-renderer']

const ACCEPT_LABELS = /^(accept all|allow all|agree|i agree|accept the use of cookies and data|すべて同意|전체 동의)$/i
const REJECT_LABELS = /^(reject all|decline all|no thanks|only necessary|necessary only|すべて拒否)$/i

export type ConsentChoice = 'accept' | 'reject'

const consentElement = () => {
  for (const selector of CONSENT_SELECTORS) {
    const element = document.querySelector<HTMLElement>(selector)
    if (element) {
      return element
    }
  }
  return null
}

const FEED_PREFIXES = ['/feed', '/results', '/@', '/channel', '/user', '/playlist']
const isFeedPage = () =>
  location.pathname === '/' || FEED_PREFIXES.some((prefix) => location.pathname.startsWith(prefix))

const feedHasItems = () => {
  if (FEED_ITEM_SELECTORS.some((selector) => document.querySelector(selector))) {
    return true
  }
  // Renderer names rot with every redesign, and a list of them is exactly how a
  // full page ends up announced as empty. Anything the page invites you to open
  // is content, whatever its tag is called this month.
  return Boolean(document.querySelector('a[href*="/watch"], a[href*="/playlist"], a[href*="/browse/"]'))
}

const signedInState = (): boolean | null => {
  if (SIGNED_IN_SELECTORS.some((selector) => document.querySelector(selector))) {
    return true
  }
  if (SIGNED_OUT_SELECTORS.some((selector) => document.querySelector(selector))) {
    return false
  }
  return null
}

const hasHistoryNudge = () => HISTORY_NUDGE_SELECTORS.some((selector) => document.querySelector(selector))

/* YouTube ships the same two buttons under a dozen labels across locales; the
 * aria-label is the only stable handle, and on mobile it is the only text node
 * the dialog has. */
const findConsentButton = (choice: ConsentChoice): HTMLElement | null => {
  const pattern = choice === 'accept' ? ACCEPT_LABELS : REJECT_LABELS
  const root = consentElement() || document
  const candidates = Array.from(
    root.querySelectorAll<HTMLElement>('button, tp-yt-paper-button, yt-button-shape button, [role="button"]'),
  )
  for (const candidate of candidates) {
    const label = (candidate.getAttribute('aria-label') || candidate.textContent || '').trim()
    if (pattern.test(label)) {
      return candidate
    }
  }
  return null
}

export function chooseConsent(choice: ConsentChoice): boolean {
  const button = findConsentButton(choice)
  if (!button) {
    // Not found by label: at least put the dialog where the user can see it.
    consentElement()?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    return false
  }
  button.click()
  return true
}

export function installFeedGate() {
  let last = ''
  let settledAt = 0
  let emptyStreak = 0
  // The shell clears its copy of this on every navigation, so an unchanged
  // state still has to be said again -- otherwise the note vanishes on reload.
  let lastEmitAt = 0

  const report = () => {
    const consent = Boolean(consentElement())
    const onFeed = isFeedPage()
    const items = onFeed && !consent && feedHasItems()
    if (consent) {
      // A dialog is a definite answer; the feed behind it is not being read.
      settledAt = 0
    } else if (!settledAt) {
      settledAt = Date.now()
    }
    // YouTube paints the grid a beat after the page says it loaded, and an empty
    // feed that fills in a second later would flash a warning.
    const waiting = !consent && onFeed && !items && Date.now() - settledAt < 5000
    // Two ticks in a row, not one: a page mid-route is an empty shell for a
    // moment, and a single sample of that moment put "Nothing loaded" over a
    // feed that was already there.
    emptyStreak = onFeed && !consent && !items && !waiting ? emptyStreak + 1 : 0
    const empty = emptyStreak >= 2
    const state = {
      consent,
      empty,
      signedIn: empty ? signedInState() : null,
      historyNudge: empty && hasHistoryNudge(),
    }
    const key = `${state.consent}:${state.empty}:${state.signedIn}:${state.historyNudge}`
    if (key !== last || Date.now() - lastEmitAt > 4000) {
      last = key
      lastEmitAt = Date.now()
      emit('feed-gate', state)
    }
  }

  report()
  const timer = setInterval(report, 1000)
  // Content scripts outlive the page: a route change starts the countdown again.
  window.addEventListener('popstate', () => {
    settledAt = 0
    emptyStreak = 0
    last = ''
    report()
  })
  document.addEventListener('yt-navigate-finish', () => {
    settledAt = 0
    emptyStreak = 0
    last = ''
    report()
  })
  window.addEventListener('beforeunload', () => clearInterval(timer))
}
