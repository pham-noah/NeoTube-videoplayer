import { holdDomMutations, releaseDomMutations } from './dom-mutations'

/*
 * A fullscreen entry is, from the page's point of view, two repaints back to
 * back: YouTube tears down and rebuilds its chrome for the fullscreen layout,
 * and the shell rotates the whole window underneath it. The shared mutation
 * observer would deliver a batch in the middle of both, which makes every
 * consumer -- player setup, blocklist, dislikes, author names -- run its own
 * scan against a document that is halfway through changing on the frames where
 * the transition is trying to hit its deadline.
 *
 * Holding delivery for the length of the window costs nothing that is missed:
 * each consumer reads the live document, so one prompt after the page settles is
 * all it ever needed. The cap below is what keeps a transition that never
 * announces itself (a fullscreen that never opens, a tap that YouTube swallows)
 * from leaving the observers held forever.
 */
const MAX_HOLD_MS = 900

const raf: (callback: () => void) => void =
  typeof requestAnimationFrame == 'function'
    ? requestAnimationFrame
    : (callback) => {
        setTimeout(callback, 16)
      }

let timer: ReturnType<typeof setTimeout> | undefined
let held = false
let holdDoc: Document | undefined

function release() {
  if (!held) {
    return
  }
  held = false
  if (timer !== undefined) {
    clearTimeout(timer)
    timer = undefined
  }
  holdDoc?.removeEventListener('fullscreenchange', release)
  holdDoc?.removeEventListener('webkitfullscreenchange', release)
  holdDoc = undefined
  // Two frames: the first one commits the rotation, the second one is the page's
  // own re-layout after it. Handing the batch back before that is the same as
  // not holding at all.
  raf(() => raf(releaseDomMutations))
}

/**
 * Hold the page's mutation batches for one fullscreen transition. Safe to call
 * again while a transition is already held: it only extends the deadline.
 */
export function beginFullscreenTransition(doc: Document = document) {
  if (!held) {
    held = true
    holdDoc = doc
    holdDomMutations()
    // Not `once`: the same document carries every entry and exit, and the
    // listener has to be there for the next one too. release() removes it.
    doc.addEventListener('fullscreenchange', release)
    doc.addEventListener('webkitfullscreenchange', release)
  }
  if (timer !== undefined) {
    clearTimeout(timer)
  }
  timer = setTimeout(release, MAX_HOLD_MS)
}
