// Drives a page over CDP, in Chrome or in the app's own WebView:
//   adb forward tcp:9333 localabstract:webview_devtools_remote_<pid>
// Usage: CDP_PORT=9333 bun scripts/harness/android-cdp.ts <page> <<'JS'
//   ... expressions, one per line, separated by a line containing only '---'
// JS
// Each block is evaluated with awaitPromise+returnByValue and printed. The `---`
// separator is not optional: without one the whole file is a single block, and a
// `!` raw call then tries to JSON.parse every line after the first as one value.

const target = process.argv[2] ?? 'page/0'
const port = process.env.CDP_PORT ?? '9222'
const url = `ws://127.0.0.1:${port}/devtools/${target}`

const blocks: string[] = []
let buf: string[] = []
for await (const line of console) {
  if (line.trim() === '---') {
    blocks.push(buf.join('\n'))
    buf = []
  } else buf.push(line)
}
if (buf.join('').trim()) blocks.push(buf.join('\n'))

const ws = new WebSocket(url)
let id = 0
const pending = new Map<number, (v: unknown) => void>()

const send = (method: string, params: Record<string, unknown> = {}) =>
  new Promise<unknown>((resolve) => {
    const mid = ++id
    pending.set(mid, resolve)
    ws.send(JSON.stringify({ id: mid, method, params }))
  })

ws.onmessage = (ev) => {
  const msg = JSON.parse(String(ev.data)) as {
    id?: number
    result?: unknown
    error?: { message?: string }
  }
  if (msg.id && pending.has(msg.id)) {
    // A refused CDP call otherwise looks like a silent no-op, which reads as
    // "the touch never landed" when the truth is "the domain is unavailable".
    pending.get(msg.id)!(msg.error ? { error: msg.error.message } : msg.result)
    pending.delete(msg.id)
  }
}

await new Promise((res, rej) => {
  ws.onopen = res
  ws.onerror = rej
})

await send('Runtime.enable')
for (const block of blocks) {
  // A block starting with `!` is a raw CDP call: `!Method.Name {"param":1}`.
  if (block.trimStart().startsWith('!')) {
    const body = block.trimStart().slice(1).trim()
    const sp = body.indexOf(' ')
    const method = sp === -1 ? body : body.slice(0, sp)
    const params = sp === -1 ? {} : JSON.parse(body.slice(sp + 1))
    console.log('SENT', method, JSON.stringify(await send(method, params)).slice(0, 200))
    continue
  }
  const r = (await send('Runtime.evaluate', {
    expression: block,
    returnByValue: true,
    awaitPromise: true,
    userGesture: true,
  })) as { result?: { value?: unknown; description?: string }; exceptionDetails?: { text?: string } }
  if (r.exceptionDetails) console.log('ERR', r.exceptionDetails.text)
  else console.log(typeof r.result?.value === 'string' ? r.result.value : JSON.stringify(r.result?.value))
}
ws.close()
// The socket can keep the loop alive after close; this script is one-shot.
setTimeout(() => process.exit(0), 50)
