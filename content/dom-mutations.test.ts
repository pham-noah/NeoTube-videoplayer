import { afterAll, beforeEach, expect, test } from 'bun:test'

/*
 * dom-mutations has no DOM of its own: it needs `document.documentElement` to
 * observe, a MutationObserver to fire, and requestAnimationFrame to land a
 * batch. All three are faked here, and handed back afterwards, because other
 * suites in this repo assert behaviour *outside* a browser by finding no
 * document at all.
 */
const host = globalThis as Record<string, unknown>
const borrowed = new Map<string, { had: boolean; value?: unknown }>()
const hold = (key: string, value: unknown) => {
  if (!borrowed.has(key)) {
    borrowed.set(key, { had: key in host, value: host[key] })
  }
  host[key] = value
}

type Callback = (records: unknown[]) => void

const observers: FakeObserver[] = []
class FakeObserver {
  constructor(private readonly callback: Callback) {
    observers.push(this)
  }
  observe() {}
  disconnect() {}
  fire(records: unknown[]) {
    this.callback(records)
  }
}

let frames: (() => void)[] = []
const runFrames = () => {
  const queued = frames
  frames = []
  for (const callback of queued) callback()
}
// One release chains three frames (rotation, re-layout, flush), so the tests
// that wait it out drain instead of counting generations.
const drainFrames = () => {
  for (let i = 0; i < 10 && frames.length; i += 1) runFrames()
}

const listeners = new Map<string, Set<() => void>>()
const fakeDocument = {
  documentElement: {},
  addEventListener(type: string, handler: () => void) {
    const set = listeners.get(type) ?? new Set()
    set.add(handler)
    listeners.set(type, set)
  },
  removeEventListener(type: string, handler: () => void) {
    listeners.get(type)?.delete(handler)
  },
}
const dispatch = (type: string) => {
  for (const handler of listeners.get(type) ?? []) handler()
}

hold('document', fakeDocument)
hold('MutationObserver', FakeObserver)
hold('requestAnimationFrame', (callback: () => void) => {
  frames.push(callback)
  return frames.length
})

// Globals have to exist before the module captures requestAnimationFrame.
const { holdDomMutations, onDomMutations, releaseDomMutations } = await import('./dom-mutations')
const { beginFullscreenTransition } = await import('./fullscreen-transition')

const latestObserver = () => observers[observers.length - 1]

beforeEach(() => {
  runFrames()
  listeners.clear()
})

afterAll(() => {
  for (const [key, saved] of borrowed) {
    if (saved.had) host[key] = saved.value
    else delete host[key]
  }
})

test('a hold drops the batch and a release asks every consumer to look once', () => {
  const seen: unknown[][] = []
  const stop = onDomMutations((records) => seen.push(records))

  latestObserver().fire([{ target: 'a' }])
  runFrames()
  expect(seen.length).toBe(1)
  expect(seen[0].length).toBe(1)

  holdDomMutations()
  latestObserver().fire([{ target: 'b' }])
  runFrames()
  expect(seen.length).toBe(1)

  releaseDomMutations()
  runFrames()
  // One synthetic batch, not the two records that were dropped: the consumers
  // scan the live document, so the prompt is all they need.
  expect(seen.length).toBe(2)
  expect(seen[1]).toEqual([])
  stop()
})

test('nested holds are counted, so two callers cannot release each other', () => {
  const seen: unknown[][] = []
  const stop = onDomMutations((records) => seen.push(records))

  holdDomMutations()
  holdDomMutations()
  latestObserver().fire([{ target: 'c' }])
  runFrames()
  expect(seen.length).toBe(0)

  releaseDomMutations()
  runFrames()
  expect(seen.length).toBe(0)

  releaseDomMutations()
  runFrames()
  expect(seen.length).toBe(1)
  stop()
})

test('a release with nothing dropped does not wake the consumers', () => {
  const seen: unknown[][] = []
  const stop = onDomMutations((records) => seen.push(records))

  holdDomMutations()
  releaseDomMutations()
  runFrames()
  expect(seen.length).toBe(0)
  stop()
})

test('the transition hold ends on the fullscreen change, two frames later', () => {
  const seen: unknown[][] = []
  const stop = onDomMutations((records) => seen.push(records))

  beginFullscreenTransition(fakeDocument as unknown as Document)
  latestObserver().fire([{ target: 'd' }])
  runFrames()
  expect(seen.length).toBe(0)

  dispatch('fullscreenchange')
  runFrames()
  // First frame commits the rotation; the batch comes back after the page's own
  // re-layout, so nothing is delivered before the queue drains.
  expect(seen.length).toBe(0)
  drainFrames()
  expect(seen.length).toBe(1)
  stop()
})

test('the transition hold expires on its own if no fullscreen ever opens', async () => {
  const seen: unknown[][] = []
  const stop = onDomMutations((records) => seen.push(records))

  beginFullscreenTransition(fakeDocument as unknown as Document)
  latestObserver().fire([{ target: 'e' }])
  runFrames()
  expect(seen.length).toBe(0)

  // The cap is 900 ms; waiting it out is the whole point of the guard.
  // The timer is real, so this test has to yield to it rather than block.
  await Bun.sleep(1000)
  expect(seen.length).toBe(0)
  drainFrames()
  expect(seen.length).toBe(1)
  stop()
})
