/*
 * Reading a watch page's description without a browser around it.
 *
 * Split out of description.ts because content/utils.ts touches window at import
 * time (Trusted Types), which would make these two readers untestable, and they
 * are the part worth testing: what is on screen, and what the page will not show.
 */

export type VideoInfo = {
  title: string
  channel: string
  views: string
  description: string
}

export type VideoInfoStrings = {
  description: string
  close: string
  copy: string
  copied: string
}

const fallbackStrings: VideoInfoStrings = {
  description: 'Description',
  close: 'Close',
  copy: 'Copy',
  copied: 'Copied',
}

// The bundle ships once and cannot translate itself, so its labels arrive from
// the app on window.NouTubeStrings (see components/page/MainPageContent.tsx).
export function getVideoInfoStrings(win: Window): VideoInfoStrings {
  const source = (win as Window & { NouTubeStrings?: Record<string, string> }).NouTubeStrings
  return {
    description: source?.description || fallbackStrings.description,
    close: source?.close || fallbackStrings.close,
    copy: source?.copy || fallbackStrings.copy,
    copied: source?.copied || fallbackStrings.copied,
  }
}

const flatText = (element: Element | null) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim()

function formatViews(count: number, lang: string) {
  if (!Number.isFinite(count) || count <= 0) {
    return ''
  }
  try {
    // Compact rather than grouped: "1.2M views" fits the meta line, "1,234,567" does not.
    return new Intl.NumberFormat(lang || undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(count)
  } catch {
    return String(count)
  }
}

/*
 * The rendered DOM is preferred for the title and the channel because it is what
 * the person is looking at, and the first thing to update after an in-page
 * navigation. The description is the other way round: a collapsed one is not in
 * the DOM at all, so ytInitialPlayerResponse is the only copy that exists until
 * someone taps "more".
 */
export function readVideoInfo(win: Window, doc: Document): VideoInfo | null {
  const details = (win as Window & { ytInitialPlayerResponse?: any }).ytInitialPlayerResponse?.videoDetails
  const rendered = flatText(
    doc.querySelector(
      'ytm-expandable-video-description-body-renderer, #description-inline-expander #description-text, #description',
    ),
  )
  const description = rendered || (typeof details?.shortDescription == 'string' ? details.shortDescription.trim() : '')
  if (!description) {
    return null
  }
  const title =
    flatText(
      doc.querySelector(
        'ytm-slim-video-metadata-section-renderer h1, h1.slim-video-information-title, ytd-watch-metadata #title h1',
      ),
    ) || (typeof details?.title == 'string' ? details.title : '')
  const channel =
    flatText(doc.querySelector('ytm-slim-owner-renderer a, #owner #channel-name a')) ||
    (typeof details?.author == 'string' ? details.author : '')
  const views = formatViews(Number(details?.viewCount), doc.documentElement?.lang || '')
  return { title, channel, views, description }
}
