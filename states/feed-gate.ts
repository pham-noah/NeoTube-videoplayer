import { observable } from '@legendapp/state'

/*
 * What the content script found in front of the feed (content/feed-gate.ts).
 *
 * Three different dead ends look the same from the app's side: YouTube asking
 * about cookies, a home feed with nothing to show because watch history is off,
 * and a home feed that is empty because the page holds no account at all. All
 * three used to read as a blank page, and the last two used to read as the same
 * sentence -- which is how a viewer with a full history ended up being told to
 * turn their history on.
 */
export interface FeedGate {
  /* YouTube's cookie sheet is open in the page and waiting for an answer. */
  consent: boolean
  /* The page is a feed, it painted nothing, and no dialog explains why. */
  empty: boolean
  /* Whether the page knows of an account: null while that cannot be told. */
  signedIn: boolean | null
  /* YouTube's own "watch history is off" card is on the page. */
  historyNudge: boolean
  /* The user said "not now" to the consent card for this page load. */
  dismissed: boolean
}

export const feedGate$ = observable<FeedGate>({
  consent: false,
  empty: false,
  signedIn: null,
  historyNudge: false,
  dismissed: false,
})

export const setFeedGate = (gate: {
  consent?: boolean
  empty?: boolean
  signedIn?: boolean | null
  historyNudge?: boolean
}) => {
  // A dialog appearing is a new situation; an earlier dismissal does not carry
  // over to it.
  const consent = Boolean(gate?.consent)
  const empty = Boolean(gate?.empty) && !consent
  feedGate$.consent.set(consent)
  feedGate$.empty.set(empty)
  feedGate$.signedIn.set(empty && typeof gate?.signedIn === 'boolean' ? gate.signedIn : null)
  feedGate$.historyNudge.set(empty && Boolean(gate?.historyNudge))
  if (consent) {
    feedGate$.dismissed.set(false)
  }
}

export const dismissFeedGate = () => feedGate$.dismissed.set(true)

export const resetFeedGate = () =>
  feedGate$.set({ consent: false, empty: false, signedIn: null, historyNudge: false, dismissed: false })
