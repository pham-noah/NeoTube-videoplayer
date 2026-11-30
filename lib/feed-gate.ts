export type FeedGateReason = 'consent' | 'signed-out' | 'history' | 'empty' | null

export interface FeedGateInput {
  /* YouTube's cookie sheet is open in the page and waiting for an answer. */
  consent?: boolean
  /* The page is a feed, it painted nothing, and nothing on it explains why. */
  empty?: boolean
  /* Whether the page knows of a Google account: null when the page is too young to say. */
  signedIn?: boolean | null
  /* YouTube's own "your watch history is off" card is on the page. */
  historyNudge?: boolean
  /* The user said "not now" to this page load. */
  dismissed?: boolean
}

/*
 * Which sentence belongs above an empty feed.
 *
 * Signed out is the case worth splitting out: YouTube's mobile home for a
 * session with no account is empty and carries its own "your history is off"
 * card, so the app used to repeat that card -- sending people to turn history
 * on in an account the webview was not even using, on a page whose only real
 * fix was signing in.
 */
export function feedGateReason(input: FeedGateInput = {}): FeedGateReason {
  if (input.dismissed) {
    return null
  }
  if (input.consent) {
    return 'consent'
  }
  if (!input.empty) {
    return null
  }
  if (input.signedIn === false) {
    return 'signed-out'
  }
  if (input.historyNudge) {
    return 'history'
  }
  return 'empty'
}
