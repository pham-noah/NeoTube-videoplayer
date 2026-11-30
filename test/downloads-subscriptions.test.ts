import { observable } from '@legendapp/state'
import { describe, expect, test } from 'bun:test'

// The downloads sheet used to read the whole map, so every progress line re-rendered it.
// These assertions pin the invariant the sheet now relies on: a root listener sees every
// nested write, a per-entry listener only sees its own entry.
describe('downloads subscriptions', () => {
  const downloads$ = observable<Record<string, { phase: string; progress: number; progressLine: string }>>({})

  test('a root listener fires for writes to any entry, an entry listener only for its own', () => {
    downloads$.set({
      'https://a': { phase: 'downloading', progress: 0, progressLine: '' },
      'https://b': { phase: 'downloading', progress: 0, progressLine: '' },
    })

    let rootFires = 0
    let aFires = 0
    let bFires = 0
    const offRoot = downloads$.onChange(() => {
      rootFires += 1
    })
    const offA = downloads$['https://a'].onChange(() => {
      aFires += 1
    })
    const offB = downloads$['https://b'].onChange(() => {
      bFires += 1
    })

    // one yt-dlp progress line writes two fields on one entry
    downloads$['https://a'].progress.set(42)
    downloads$['https://a'].progressLine.set('[download]  42.0% of 10MiB')

    expect(aFires).toBe(2)
    expect(rootFires).toBe(2)
    expect(bFires).toBe(0)

    offRoot()
    offA()
    offB()
  })

  test('the row signature only changes when the set of rows changes', () => {
    downloads$.set({
      'https://a': { phase: 'downloading', progress: 0, progressLine: '' },
    })
    const keys = () => Object.keys(downloads$.get()).join('\n')

    const before = keys()
    downloads$['https://a'].progress.set(99)
    expect(keys()).toBe(before)

    downloads$['https://c'].set({ phase: 'downloading', progress: 0, progressLine: '' })
    expect(keys()).toBe(`${before}\nhttps://c`)
  })
})
