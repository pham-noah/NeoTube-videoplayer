/*
 * The home switcher crosses an origin, so the next page starts from nothing:
 * a fresh DNS lookup, TCP handshake and TLS handshake before the first byte of
 * YouTube Music's shell is even requested. On a phone that is a few hundred
 * milliseconds of pure waiting, paid at the one moment the app already feels
 * slow -- and it is the only part of that wait the app can remove, because the
 * rest is the destination's own boot.
 *
 * A preconnect reserves the socket while the current page is still up, so the
 * switch only has to send the request. It is idle cost: one unused connection,
 * dropped after a few seconds if the switch never happens.
 */
const OTHER_HOME: Record<string, string[]> = {
  'music.youtube.com': ['https://m.youtube.com', 'https://www.youtube.com'],
  'm.youtube.com': ['https://music.youtube.com'],
  'www.youtube.com': ['https://music.youtube.com'],
}

export function installHomePreconnect(doc: Document, win: Window) {
  const targets = OTHER_HOME[win.location?.hostname || '']
  if (!targets || doc.querySelector('link[data-nou-preconnect]')) {
    return
  }
  for (const href of targets) {
    const preconnect = doc.createElement('link')
    preconnect.rel = 'preconnect'
    preconnect.href = href
    preconnect.setAttribute('data-nou-preconnect', '')
    // The certificate of a music/youtube origin is the one already used for
    // media and static assets on the other side, so the handshake is worth
    // including; without it only DNS and TCP were saved.
    preconnect.crossOrigin = 'anonymous'
    doc.head?.appendChild(preconnect)

    const dns = doc.createElement('link')
    dns.rel = 'dns-prefetch'
    dns.href = href
    dns.setAttribute('data-nou-preconnect', '')
    doc.head?.appendChild(dns)
  }
}
