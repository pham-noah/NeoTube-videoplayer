/*
 * Anything the app draws over a playing video has to be appended to the root
 * that is actually on screen. In fullscreen only the fullscreen element's
 * subtree is rendered, so a badge or a card put on <body> is simply not painted
 * -- YouTube's own description sheet has exactly this bug in this app, which is
 * why the description card exists at all.
 */
export function overlayHost(doc: Document = document): HTMLElement {
  const element = (doc.fullscreenElement ||
    (doc as Document & { webkitFullscreenElement?: Element | null }).webkitFullscreenElement) as HTMLElement | null
  return element || doc.body
}
