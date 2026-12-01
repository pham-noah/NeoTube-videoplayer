#!/usr/bin/env bun
/**
 * The web preview, and fixtures for the lists it can show.
 *
 *   bun scripts/preview.mjs                                   # start expo web on :8099, wait for it
 *   bun scripts/preview.mjs --seed                            # print the seeding script
 *   bun scripts/preview.mjs --seed --cdp http://127.0.0.1:9222 # ...and run it in that browser
 *   bun scripts/preview.mjs --stop                            # stop whatever holds the port
 *   knobs: --history=300 --library=120 --folders=3 --feeds=0 --port=8099
 *
 * The webview is an iframe and stays blank without the native bridge, so this is not
 * a phone. The toolbar, the sheets, the lists and every row tap are real, and that is
 * the only way to look at a UI change without installing anything.
 *
 * The expensive half is not `expo start --web`; it is having a library big enough to
 * exercise a list against. legend-state's IndexedDB records are keyed by the
 * observable's own `itemID`, and a wrong shape fails far from the seed: history rows
 * written under `bookmarks` write without complaint, then `getBookmarkUrls()` reads
 * `x.json.deleted` off them and every screen holding the header dies on
 * `allStarred.has(...)`. The shapes below are the interfaces in `states/`.
 *
 * Never call `indexedDB.deleteDatabase('noutube')` while the preview is open: the app
 * holds the connection, the request parks in `onblocked`, and the tab wedges. Every
 * seed here overwrites with `put`, which is what a repeated run wants anyway.
 */

import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dir, '..')
const win = process.platform === 'win32'
const log = (msg = '') => process.stdout.write(`${msg}\n`)

const argv = process.argv.slice(2)
const arg = (name, fallback) => {
  const eq = argv.find((a) => a.startsWith(`--${name}=`))
  if (eq) return eq.slice(name.length + 3)
  const at = argv.indexOf(`--${name}`)
  if (at !== -1 && argv[at + 1] && !argv[at + 1].startsWith('--')) return argv[at + 1]
  return fallback
}
const num = (name, fallback) => Number(arg(name, fallback)) || fallback
const has = (flag) => argv.includes(`--${flag}`)

const THUMB = 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'
const DAY = 86_400_000

/** A stable 11-character id, so two runs produce the same fixtures and the same screenshot. */
function videoId(i) {
  const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-'
  let n = i + 1
  let out = ''
  while (out.length < 11) {
    out += alphabet[n % alphabet.length]
    n = Math.floor(n / alphabet.length) + (i + 1) * 7
  }
  return out
}

function historyRecord({ count = 300, now = Date.now() } = {}) {
  return {
    id: 'history',
    bookmarks: Array.from({ length: count }, (_, i) => {
      const id = videoId(i)
      const duration = 120 + ((i * 37) % 900)
      // Every third row is unwatched (the "In progress" chip must skip it), every
      // fourth is finished, the rest sit mid-video where the resume logic shows.
      const current = i % 3 === 0 ? 0 : i % 4 === 0 ? duration : Math.round(duration / 3)
      return {
        id: `hid-${i}`,
        videoId: id,
        url: `https://m.youtube.com/watch?v=${id}`,
        title: `Fixture video ${i + 1}`,
        thumbnail: THUMB,
        duration,
        current,
        updatedAt: now - i * 3 * 3_600_000,
      }
    }),
  }
}

function libraryRecord({ count = 120, now = Date.now() } = {}) {
  return {
    id: 'bookmarks',
    bookmarks: Array.from({ length: count }, (_, i) => {
      const id = videoId(i * 3)
      return {
        id: `bid-${i}`,
        url: `https://www.youtube.com/watch?v=${id}`,
        title: `Fixture video ${i + 1}`,
        thumbnail: THUMB,
        // Bookmark.created_at is a Date, not a number: IndexedDB keeps it through the
        // structured clone, and the row formats it without a guard.
        createdAtMs: now - i * DAY,
        updatedAtMs: now - i * DAY,
        json: { id: `bid-${i}`, thumbnail: THUMB },
      }
    }),
  }
}

function folderRecord({ count = 3, now = Date.now() } = {}) {
  return {
    id: 'folders',
    folders: Array.from({ length: count }, (_, i) => ({
      id: `fid-${i}`,
      name: `Fixture folder ${i + 1}`,
      createdAtMs: now - i * DAY,
      updatedAtMs: now - i * DAY,
      json: { tab: 'yt' },
    })),
  }
}

function feedsRecord({ count = 0, now = Date.now() } = {}) {
  return {
    id: 'feeds',
    feeds: Array.from({ length: count }, (_, i) => ({
      id: `@fixture-channel-${i}`,
      fetchedAtMs: now - i * 3_600_000,
      latestPublishedAtMs: now - (i + 1) * DAY,
    })),
  }
}

/** The record set a default `--seed` writes, with the knobs the CLI exposes. */
export function fixtures({ history = 300, library = 120, folders = 3, feeds = 0, now = Date.now() } = {}) {
  const records = []
  if (history > 0) records.push(historyRecord({ count: history, now }))
  if (library > 0) records.push(libraryRecord({ count: library, now }))
  if (folders > 0) records.push(folderRecord({ count: folders, now }))
  if (feeds > 0) records.push(feedsRecord({ count: feeds, now }))
  return records
}

/** An expression that writes the records into the app's own database and reports the
 *  counts it read back: a seed that silently wrote nothing looks exactly like a seed
 *  that worked, until a sheet renders empty. */
export function seedScript(records) {
  return `(async () => {
  const raw = ${JSON.stringify(records)}
  const asDate = (record, field) => {
    if (record[field] !== undefined) record[field] = new Date(record[field])
    return record
  }
  const rows = raw.map((record) => {
    if (record.bookmarks && record.id === 'bookmarks') record.bookmarks = record.bookmarks.map((b) => {
      b.created_at = new Date(b.createdAtMs); delete b.createdAtMs
      b.updated_at = new Date(b.updatedAtMs); delete b.updatedAtMs
      return b
    })
    if (record.folders) record.folders = record.folders.map((f) => {
      f.created_at = new Date(f.createdAtMs); delete f.createdAtMs
      f.updated_at = new Date(f.updatedAtMs); delete f.updatedAtMs
      return f
    })
    if (record.feeds) record.feeds = record.feeds.map((f) => {
      f.fetchedAt = new Date(f.fetchedAtMs); delete f.fetchedAtMs
      if (f.latestPublishedAtMs !== undefined) { f.latestPublishedAt = new Date(f.latestPublishedAtMs); delete f.latestPublishedAtMs }
      return f
    })
    return record
  })
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open('noutube')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  await new Promise((resolve, reject) => {
    const tx = db.transaction('store', 'readwrite')
    for (const record of rows) tx.objectStore('store').put(record)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
  const counts = await new Promise((resolve, reject) => {
    const tx = db.transaction('store', 'readonly')
    const store = tx.objectStore('store')
    const out = {}
    for (const record of rows) {
      const req = store.get(record.id)
      req.onsuccess = () => {
        const value = req.result ?? {}
        out[record.id] = (value.bookmarks ?? value.folders ?? value.feeds ?? []).length
      }
    }
    tx.oncomplete = () => resolve(out)
    tx.onerror = () => reject(tx.error)
  })
  return counts
})()`
}

const isUp = async (port) => {
  try {
    const res = await fetch(`http://localhost:${port}/`, { signal: AbortSignal.timeout(2000) })
    return res.ok
  } catch {
    return false
  }
}

const pidsOnPort = (port) => {
  if (win) {
    const out = spawnSync('netstat', ['-ano'], { encoding: 'utf8', shell: true }).stdout ?? ''
    return [
      ...new Set(
        out
          .split(/\r?\n/)
          .filter((line) => line.includes(`:${port} `) && line.includes('LISTENING'))
          .map((line) => line.trim().split(/\s+/).pop()),
      ),
    ]
  }
  const out = spawnSync('lsof', ['-ti', `tcp:${port}`], { encoding: 'utf8' }).stdout ?? ''
  return out.split(/\s+/).filter(Boolean)
}

function stop(port) {
  const pids = pidsOnPort(port)
  if (!pids.length) return log(`nothing is listening on ${port}`)
  for (const pid of pids) {
    spawnSync(win ? 'taskkill' : 'kill', win ? ['/PID', pid, '/T', '/F'] : ['-9', pid], { stdio: 'ignore', shell: win })
  }
  log(`stopped ${pids.length} process${pids.length === 1 ? '' : 'es'} on ${port}`)
}

async function start(port) {
  if (await isUp(port)) return log(`already serving http://localhost:${port}`)
  log(`starting expo web on ${port} …`)
  const logFile = path.join(os.tmpdir(), 'nt-preview.log')
  const fd = fs.openSync(logFile, 'w')
  // Detached and unref'd: the point is a server that outlives this command, so the
  // next thing you run can open a browser against it.
  const child = spawn('bun', ['x', 'expo', 'start', '--web', '--port', String(port)], {
    cwd: ROOT,
    detached: true,
    stdio: ['ignore', fd, fd],
    shell: win,
    env: { ...process.env, BROWSER: 'none', EXPO_NO_TELEMETRY: '1' },
  })
  child.unref()
  const started = Date.now()
  while (Date.now() - started < 180_000) {
    if (await isUp(port)) {
      log(`\n  ready   http://localhost:${port}  (${((Date.now() - started) / 1000).toFixed(0)} s)`)
      log(`  seed    bun scripts/preview.mjs --seed --cdp http://127.0.0.1:9222`)
      log(`  stop    bun scripts/preview.mjs --stop`)
      log(`  log     ${logFile}`)
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
  log(`\n  the dev server did not answer within 180 s — tail of ${logFile}:`)
  log(fs.readFileSync(logFile, 'utf8').split(/\r?\n/).slice(-12).join('\n'))
  process.exitCode = 1
}

/** Runs an expression in a page of a browser already listening on a DevTools port. */
async function evaluateInBrowser(cdp, expression, port) {
  const base = cdp.replace(/\/$/, '')
  let targets
  try {
    targets = await (await fetch(`${base}/json/list`, { signal: AbortSignal.timeout(4000) })).json()
  } catch {
    throw new Error(
      `nothing is listening on ${base} — start a browser with --remote-debugging-port=9222 (or pass the address it did open), or run \`bun scripts/preview.mjs --seed\` and paste the script into the page`,
    )
  }
  const page =
    targets.find((t) => t.type === 'page' && String(t.url).includes(`:${port}`)) ??
    targets.find((t) => t.type === 'page')
  if (!page) throw new Error(`no page in ${base} — open http://localhost:${port} first`)

  const socket = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    socket.onopen = resolve
    socket.onerror = () => reject(new Error(`could not attach to ${page.webSocketDebuggerUrl}`))
  })
  try {
    const reply = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('the page did not answer Runtime.evaluate in 20 s')), 20_000)
      socket.onmessage = (event) => {
        const message = JSON.parse(String(event.data))
        if (message.id !== 1) return
        clearTimeout(timer)
        resolve(message)
      }
      socket.send(
        JSON.stringify({
          id: 1,
          method: 'Runtime.evaluate',
          params: { expression, awaitPromise: true, returnByValue: true },
        }),
      )
    })
    if (reply.error) throw new Error(reply.error.message)
    const { exceptionDetails, result } = reply.result
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
    return result.value
  } finally {
    socket.close()
  }
}

async function main() {
  const port = num('port', 8099)
  if (has('stop')) return stop(port)

  const records = fixtures({
    history: num('history', 300),
    library: num('library', 120),
    folders: num('folders', 3),
    feeds: num('feeds', 0),
  })
  const script = seedScript(records)
  const counts = records.map((r) => `${(r.bookmarks ?? r.folders ?? r.feeds).length} ${r.id}`).join(', ')

  if (has('seed')) {
    if (!has('cdp')) {
      log(`/* ${counts} */`)
      log(script)
      return
    }
    log(`seeding ${counts} into http://localhost:${port} …`)
    const written = await evaluateInBrowser(arg('cdp'), script, port)
    log(`  wrote   ${JSON.stringify(written)}`)
    log(`  reload the page: the stores hydrate on mount, not on write`)
    return
  }

  await start(port)
}

if (import.meta.main) await main()

export { evaluateInBrowser, pidsOnPort, start, stop }
