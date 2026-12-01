// Injects the built content bundle into a live Android app WebView and reloads it,
// so the code under test runs in the real app instead of a rebuilt APK.
// Usage: CDP_PORT=9333 bun scripts/harness/android-inject.ts <page/id> <bundle.js>

const target = process.argv[2]
const bundlePath = process.argv[3]
if (!target || !bundlePath) {
  console.error('usage: android-inject.ts <page/id> <bundle.js>')
  process.exit(1)
}

const source = await Bun.file(bundlePath).text()
const ws = new WebSocket(`ws://127.0.0.1:${process.env.CDP_PORT ?? '9222'}/devtools/${target}`)
let id = 0
const pending = new Map<number, (v: unknown) => void>()

const send = (method: string, params: Record<string, unknown> = {}) =>
  new Promise<unknown>((resolve) => {
    const mid = ++id
    pending.set(mid, resolve)
    ws.send(JSON.stringify({ id: mid, method, params }))
  })

ws.onmessage = (ev) => {
  const msg = JSON.parse(String(ev.data)) as { id?: number; result?: unknown }
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)!(msg.result)
    pending.delete(msg.id)
  }
}

await new Promise((res, rej) => {
  ws.onopen = res
  ws.onerror = rej
})

await send('Page.enable')
await send('Runtime.enable')

/* The native side sets window.isAndroid and window.NouTubeToken before the app's
 * own bundle runs, and the content script bails without them -- so a bare
 * Page.addScriptToEvaluateOnNewDocument installs nothing after the reload. Read
 * the live token first and seed both globals ahead of the bundle; a placeholder
 * token gets the gestures installed but every bridge call rejects. */
const probe = (await send('Runtime.evaluate', {
  expression: 'JSON.stringify({ token: window.NouTubeToken ?? null, isAndroid: window.isAndroid ?? null })',
  returnByValue: true,
})) as { result?: { value?: string } }
const live = JSON.parse(probe.result?.value ?? '{}') as { token?: string | null }
if (!live.token) {
  console.error('no NouTubeToken on this page: open a watch page in the app first')
  process.exit(1)
}
const seed = `window.isAndroid = true; window.NouTubeToken = ${JSON.stringify(live.token)};\n`

console.log('injecting', source.length, 'bytes with token', live.token.slice(0, 6) + '…')
console.log(
  'scriptId:',
  JSON.stringify(await send('Page.addScriptToEvaluateOnNewDocument', { source: seed + source })).slice(0, 120),
)
await send('Page.reload', { ignoreCache: true })
setTimeout(() => process.exit(0), 1500)
