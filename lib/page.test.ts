import { describe, expect, it } from 'bun:test'
import { getPageType } from './page-type'
import { getThumbnail, getVideoThumbnail } from './page'
import { removeTrackingParams } from './tracking-url'

describe('getPageType', () => {
  it('does not mark youtube results pages as starrable', () => {
    expect(getPageType('https://m.youtube.com/results?search_query=test')).toEqual({
      home: 'yt',
      type: 'results',
      canStar: false,
    })
  })

  it('keeps handle pages starrable as channels', () => {
    expect(getPageType('https://m.youtube.com/@demo')).toEqual({
      home: 'yt',
      type: 'channel',
      canStar: true,
    })
  })
})

describe('getThumbnail', () => {
  it('asks for the row-sized image by default, the half-weight one', () => {
    // A row draws its thumbnail 112–124 dp wide, so mqdefault covers it even at 3×
    // density; hqdefault costs twice the bytes (35,012 vs 17,714 measured) for pixels
    // the row throws away, and three times the decoded bitmap.
    expect(getThumbnail('https://www.youtube.com/watch?v=aqz-KE-bpKQ')).toBe(
      'https://img.youtube.com/vi/aqz-KE-bpKQ/mqdefault.jpg',
    )
  })

  it('keeps the larger image for a card that spans the screen', () => {
    expect(getThumbnail('https://www.youtube.com/watch?v=aqz-KE-bpKQ', 'card')).toBe(
      'https://img.youtube.com/vi/aqz-KE-bpKQ/hqdefault.jpg',
    )
    expect(getVideoThumbnail('aqz-KE-bpKQ', 'card')).toBe('https://img.youtube.com/vi/aqz-KE-bpKQ/hqdefault.jpg')
  })

  it('returns nothing for a URL with no video id', () => {
    expect(getThumbnail('https://www.youtube.com/@somechannel')).toBeUndefined()
    expect(getThumbnail('not a url')).toBeUndefined()
  })
})

describe('removeTrackingParams', () => {
  it('removes YouTube sharing tracking parameters', () => {
    expect(removeTrackingParams('https://www.youtube.com/watch?v=abc&pp=tracking&si=tracking&t=12')).toBe(
      'https://www.youtube.com/watch?v=abc&t=12',
    )
  })
})
