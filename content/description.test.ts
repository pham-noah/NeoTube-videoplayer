import { describe, expect, test } from 'bun:test'
import { getVideoInfoStrings, readVideoInfo } from './video-info'

/*
 * A stand-in for the two things readVideoInfo touches: one query for the text
 * on screen, and documentElement.lang for number formatting. Each entry only
 * needs the fragment of the selector it stands in for.
 */
function docWith(nodes: Record<string, string>, lang = 'en') {
  return {
    documentElement: { lang },
    querySelector: (selector: string) => {
      for (const [needle, text] of Object.entries(nodes)) {
        if (selector.includes(needle)) {
          return { textContent: text }
        }
      }
      return null
    },
  } as unknown as Document
}

const playerResponse = (details: Record<string, unknown>) =>
  ({ ytInitialPlayerResponse: { videoDetails: details } }) as unknown as Window

const emptyDoc = docWith({})

describe('readVideoInfo', () => {
  test('the collapsed description comes from the player response, which is the only copy of it', () => {
    const win = playerResponse({
      title: 'Big Buck Bunny',
      author: 'Blender',
      viewCount: '1234567',
      shortDescription: 'A short film.',
    })

    expect(readVideoInfo(win, emptyDoc)).toEqual({
      title: 'Big Buck Bunny',
      channel: 'Blender',
      views: '1.2M',
      description: 'A short film.',
    })
  })

  test('what is on screen wins for the title and the channel', () => {
    const win = playerResponse({ title: 'Stale title', author: 'Stale channel', shortDescription: 'Body' })
    const doc = docWith({
      'ytm-slim-video-metadata-section-renderer': ' Now playing ',
      'ytm-slim-owner-renderer': 'The channel',
    })

    expect(readVideoInfo(win, doc)).toMatchObject({ title: 'Now playing', channel: 'The channel' })
  })

  test('an expanded description on the page is used when there is no player response', () => {
    const doc = docWith({ 'ytm-expandable-video-description-body-renderer': 'Rendered text' })
    expect(readVideoInfo({} as Window, doc)?.description).toBe('Rendered text')
  })

  test('no description anywhere means no reader, so the tap can fall through to YouTube', () => {
    expect(readVideoInfo(playerResponse({ title: 'T', author: 'A' }), emptyDoc)).toBeNull()
    expect(readVideoInfo({} as Window, emptyDoc)).toBeNull()
  })

  test('an unknown view count leaves the meta line alone instead of printing NaN', () => {
    const win = playerResponse({ shortDescription: 'Body' })
    expect(readVideoInfo(win, emptyDoc)?.views).toBe('')
  })
})

describe('getVideoInfoStrings', () => {
  test('the app supplies the labels', () => {
    const win = { NouTubeStrings: { description: 'Descripción', close: 'Cerrar' } } as unknown as Window
    expect(getVideoInfoStrings(win)).toMatchObject({ description: 'Descripción', close: 'Cerrar' })
  })

  test('an older shell without the keys still gets readable English', () => {
    expect(getVideoInfoStrings({} as Window).close).toBe('Close')
  })
})
