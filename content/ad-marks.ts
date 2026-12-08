import { onDomMutations } from './dom-mutations'

// Ads the page still renders even though the feed data was stripped of them on
// the way in (lib/intercept.ts): whatever a page paints anyway, plus the
// in-feed slots YouTube injects after the first screen.
const adSelector = [
  'ytd-ad-slot-renderer',
  'ytd-in-feed-ad-layout-renderer',
  'ad-slot-renderer',
  'ytd-statement-banner-renderer',
  '.ytwFeedAdMetadataViewModelHostMetadata',
].join(',')

// The cells an ad can occupy. A cell holding one is hidden whole, otherwise the
// hidden ad leaves a blank tile behind.
const cellSelector = [
  'ytd-rich-item-renderer',
  'ytd-rich-section-renderer',
  'ytd-item-section-renderer',
  'ytm-rich-item-renderer',
  'ytm-rich-section-renderer',
  'ytm-item-section-renderer',
].join(',')

const adAttribute = 'data-nou-ad'

/* This work used to belong to nine `:has()` rules in the injected stylesheet.
 * `:has()` is a descendant test, so the style engine cannot key it to anything:
 * every card in the feed is treated as possibly invalidated whenever the
 * document mutates -- and a feed mutates continuously while scrolling. An
 * attribute is decided once, when the card arrives, and the sheet only has to
 * match `[data-nou-ad]`. */
function markCell(cell: Element | null) {
  if (!cell) {
    return
  }
  cell.toggleAttribute(adAttribute, cell.querySelector(adSelector) !== null)
}

/** Mark every card under `root` that holds an ad. */
export function markAds(root: ParentNode = document) {
  for (const cell of Array.from(root.querySelectorAll(cellSelector))) {
    markCell(cell)
  }
}

/** Mark whatever card a newly inserted node brings with it. */
export function markAddedNode(node: Element) {
  // An ad slot rendering into a card that is already on the page.
  if (node.matches(adSelector)) {
    markCell(node.closest(cellSelector))
  }
  // The card itself, with or without its ad already inside it.
  if (node.matches(cellSelector)) {
    markCell(node)
  } else {
    markAds(node)
  }
}

export function installAdMarks() {
  markAds()
  onDomMutations((mutations) => {
    for (const mutation of mutations) {
      for (const node of Array.from(mutation.addedNodes)) {
        if (node instanceof Element) {
          markAddedNode(node)
        }
      }
    }
  })
}
