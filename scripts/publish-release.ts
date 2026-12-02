#!/usr/bin/env bun
/**
 * Publish the artefact build-release.mjs just verified. One command, no card, no delegate.
 *
 *   bun scripts/build-release.mjs --publish --summary "one line for Discord"
 *   bun scripts/publish-release.ts --dry-run          # rehearse on the current version
 *
 * The order is the point: preflight refuses a tree that cannot publish; the snapshot is
 * copied from a HEAD that is on origin; the tag is made once; the release is created with
 * the single APK; the digest is read back from the upload and compared with the file on
 * disk; only then is the checksums block appended; and the audit is the last word, because
 * it is the one check that can still fail after the page is public.
 *
 * Why not inside build-release.mjs: that file is the build's toolchain story (mirror,
 * staging, keystore), this one is the repository's. Keeping them apart means an APK built
 * earlier can be published without rebuilding — a second build of the same tree never
 * hashes the same, and swapping the asset would invalidate a digest already on the page.
 */

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

import {
  RELEASE_REPO,
  apkCodeFor,
  apkName,
  checksumsBlock,
  composeBody,
  notesPath,
  parseManifest,
  runPreflight,
  type ApkInfo,
} from './release-preflight'

const ROOT = path.resolve(import.meta.dir, '..')
const PUBLIC = path.resolve(ROOT, '..', 'public')
const OUT = path.resolve(ROOT, '..', 'release')
/** #neotube-videoplayer, the channel the release notes already point readers at. */
const DEFAULT_CHANNEL = '1570067164507938876'
/** The id `app.config.ts` stamps. `android/` is prebuild output and can lag it, and the
 *  APK's own versionCode is `100 × package.json's + 4`, not the package.json number. */
const APP_ID = 'dev.neotube.app'
const SCRATCH = path.join(process.env.LOCALAPPDATA ?? '.', 'hermes', 'cache', 'scratch')

const log = (msg = '') => process.stdout.write(`${msg}\n`)
const step = (msg: string) => log(`\n== ${msg}`)

function die(msg: string): never {
  log(`\nFAILED: ${msg}`)
  process.exit(1)
}

type Opts = {
  apk: string
  publicDir: string
  repo: string
  channel: string
  summary: string
  announce: boolean
  dryRun: boolean
  help: boolean
}

function parseArgs(argv: string[]): Opts {
  const opts: Opts = {
    apk: '',
    publicDir: PUBLIC,
    repo: RELEASE_REPO,
    channel: DEFAULT_CHANNEL,
    summary: '',
    announce: false,
    dryRun: false,
    help: false,
  }

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const value = () => {
      if (arg.includes('=')) return arg.slice(arg.indexOf('=') + 1)
      const next = argv[++i]
      if (next === undefined) die(`${arg} needs a value (try --help)`)
      return next
    }
    // Exact match, so `--apk` cannot swallow `--apkfoo`; `=` form still works.
    const takes = (flag: string) => arg === flag || arg.startsWith(`${flag}=`)
    if (arg === '--dry-run') opts.dryRun = true
    else if (arg === '--announce') opts.announce = true
    else if (arg === '--help' || arg === '-h') opts.help = true
    else if (takes('--apk')) opts.apk = path.resolve(value())
    else if (takes('--public')) opts.publicDir = path.resolve(value())
    else if (takes('--repo')) opts.repo = value()
    else if (takes('--channel')) opts.channel = value()
    else if (takes('--summary')) opts.summary = value()
    else die(`unknown argument: ${arg} (try --help)`)
  }
  return opts
}

function printHelp() {
  log(`NeoTube publish — snapshot, tag, release, digest read-back, audit

  --apk=<file>       APK to publish (default: ../release/NeoTube-<version>-arm64-v8a.apk)
  --public=<dir>     clone of ${RELEASE_REPO} (default: ../public)
  --repo=<slug>      override the public repository
  --summary="…"      the one line Discord shows; required with --announce
  --announce         post to #neotube-videoplayer, then read the message back
  --channel=<id>     Discord channel id (default ${DEFAULT_CHANNEL})
  --dry-run          print every step and command, mutate nothing
`)
}

// A dry run prints the same commands a real run would, so the rehearsal is worth reading.
let DRY = false

function exec(cmd: string, args: string[], opts: { capture?: boolean; allowFail?: boolean } = {}): string {
  log(`    ${cmd} ${args.map((a) => (/[\s"]/.test(a) ? JSON.stringify(a) : a)).join(' ')}`)
  // Capturing never mutates, so reads keep running in a dry run; only the commands that
  // write are printed instead of executed.
  if (DRY && !opts.capture) return ''
  const res = spawnSync(cmd, args, { encoding: 'utf8', stdio: opts.capture ? 'pipe' : 'inherit' })
  const code = res.status ?? 1
  if (code !== 0 && !opts.allowFail) die(`${cmd} exited ${code}\n${res.stdout ?? ''}${res.stderr ?? ''}`)
  return `${res.stdout ?? ''}`
}

function sha256(file: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

function sameFile(a: string, b: string): boolean {
  try {
    return fs.statSync(a).isFile() && fs.statSync(b).isFile() && sha256(a) === sha256(b)
  } catch {
    return false
  }
}

function newestBuildTools(): string {
  const home = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || `${process.env.LOCALAPPDATA}/Android/Sdk`
  const dir = path.join(home, 'build-tools')
  if (!fs.existsSync(dir)) die(`no build-tools under ${dir} — set ANDROID_HOME`)
  const versions = fs.readdirSync(dir).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  return path.join(dir, versions[versions.length - 1])
}

/** Read the facts the page quotes from the exact file that will be uploaded. */
function inspect(apk: string): ApkInfo & { versionName: string } {
  const dir = newestBuildTools()
  const aapt2 = fs.existsSync(path.join(dir, 'aapt2.exe')) ? path.join(dir, 'aapt2.exe') : path.join(dir, 'aapt2')
  const res = spawnSync(aapt2, ['dump', 'badging', apk], { encoding: 'utf8' })
  if ((res.status ?? 1) !== 0) die(`aapt2 could not read ${apk}\n${res.stderr ?? ''}`)
  const out = res.stdout ?? ''

  const pkg = /package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'/.exec(out)
  const abi = /native-code: '([^']+)'/.exec(out)
  if (!pkg || !abi) die(`aapt2 output lacks package or abi for ${apk}`)

  // build-tools 37 stopped printing `sdkVersion:` in badging, so the minSdk the page
  // quotes has to come from the merged manifest itself rather than from a default.
  let minSdk = /^(?:sdkVersion|minSdkVersion):'(\d+)'/m.exec(out)?.[1]
  if (!minSdk) {
    const tree = spawnSync(aapt2, ['dump', 'xmltree', '--file', 'AndroidManifest.xml', apk], { encoding: 'utf8' })
    minSdk = /minSdkVersion\(0x0101020c\)=(\d+)/.exec(tree.stdout ?? '')?.[1]
  }
  if (!minSdk) die(`could not read minSdkVersion from ${apk}`)

  return {
    packageName: pkg[1],
    versionCode: Number(pkg[2]),
    versionName: pkg[3],
    minSdk,
    arch: abi[1],
    size: fs.statSync(apk).size,
    sha256: sha256(apk),
  }
}

/** Copy the tracked tree over the public clone and delete what the source no longer has.
 *  Tracked only, on both sides: `android/`, the keystore, `desktop/out` and anything else
 *  the public clone ignores locally must survive a snapshot. */
function snapshot(publicDir: string): { copied: number; removed: number } {
  const tracked = exec('git', ['-C', ROOT, 'ls-files', '-z'], { capture: true }).split('\0').filter(Boolean)
  const wanted = new Set(tracked)
  let copied = 0
  let removed = 0

  for (const rel of tracked) {
    const from = path.join(ROOT, rel)
    const to = path.join(publicDir, rel)
    if (!fs.existsSync(from)) die(`tracked but missing in the source tree: ${rel}`)
    if (sameFile(from, to)) continue
    if (!DRY) {
      fs.mkdirSync(path.dirname(to), { recursive: true })
      fs.copyFileSync(from, to)
    }
    copied++
  }

  // The public clone's own index is the list of files this repo owns; ignored local
  // artefacts are none of our business.
  const published = exec('git', ['-C', publicDir, 'ls-files', '-z'], { capture: true }).split('\0').filter(Boolean)
  for (const rel of published) {
    if (wanted.has(rel)) continue
    if (!DRY) fs.rmSync(path.join(publicDir, rel), { force: true })
    removed++
  }

  return { copied, removed }
}

type RemoteAsset = { name: string; size: number; digest: string | null }

function readBack(repo: string, version: string): { assets: RemoteAsset[]; body: string } {
  const raw = exec('gh', ['api', `repos/${repo}/releases/tags/v${version}`], { capture: true })
  const json = JSON.parse(raw) as { assets?: RemoteAsset[]; body?: string }
  return { assets: json.assets ?? [], body: json.body ?? '' }
}

/** GitHub computes the digest asynchronously; a missing one is not a pass. */
function waitForDigest(repo: string, version: string): RemoteAsset {
  for (let attempt = 1; attempt <= 6; attempt++) {
    const { assets } = readBack(repo, version)
    if (assets.length === 1 && assets[0].digest) return assets[0]
    log(`    no digest yet (attempt ${attempt}/6) — waiting 5s`)
    Bun.sleepSync(5000)
  }
  die('GitHub never reported a digest for the upload — do not trust the page')
}

/** The send's exit code is not evidence; the message in the channel is. */
function verifyAnnouncement(channel: string, needle: string) {
  const envFile = path.join(process.env.LOCALAPPDATA ?? '', 'hermes', '.env')
  const token = fs.existsSync(envFile)
    ? /^DISCORD_BOT_TOKEN=(.+)$/m.exec(fs.readFileSync(envFile, 'utf8'))?.[1]?.trim()
    : undefined
  if (!token) return log('    ! no DISCORD_BOT_TOKEN — the message stays unverified')

  const res = spawnSync(
    'curl',
    ['-sS', '-H', `Authorization: Bot ${token}`, `https://discord.com/api/v10/channels/${channel}/messages?limit=10`],
    { encoding: 'utf8' },
  )
  // Discord answers a refusal with an object; a body that is not an array is not a read, and
  // calling `.find` on it would surface as a bare TypeError instead of "post it by hand".
  let body: unknown
  try {
    body = JSON.parse(res.stdout || 'null')
  } catch {
    die(
      `Discord answered ${res.status ?? '?'} with something that is not JSON: ${(res.stderr || '').trim().split('\n')[0]}`,
    )
  }
  if (!Array.isArray(body))
    die(`Discord refused the channel read (${res.status ?? '?'}) — the message stays unverified, post it by hand`)
  const messages = body as { id: string; content: string; timestamp: string }[]
  const hit = messages.find((m) => m.content.includes(needle))
  if (!hit) die('the announcement is not in the channel — post it by hand, do not assume it went')
  log(`    message ${hit.id} at ${hit.timestamp}`)
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.help) return printHelp()
  DRY = opts.dryRun

  const manifest = parseManifest(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  const version = manifest.version
  const tag = `v${version}`
  const apk = opts.apk || path.join(OUT, apkName(version))
  const notes = path.join(ROOT, notesPath(version))

  log(`NeoTube publish ${tag}${DRY ? '  (dry run — nothing is written)' : ''}`)
  log(`  apk     ${apk}`)
  log(`  notes   ${notes}`)
  log(`  public  ${opts.publicDir}`)

  if (!fs.existsSync(apk)) die(`no APK at ${apk} — run bun scripts/build-release.mjs first`)

  // A rehearsal reports the gates instead of stopping at them, so it can show the plan
  // for a version that is already out.
  step('preflight')
  for (const check of runPreflight(ROOT, { remote: !DRY, resume: !DRY })) {
    log(`  ${check.ok ? 'ok  ' : 'FAIL'}  ${check.name}  ${check.detail}`)
    if (!check.ok && !DRY) die(`preflight: ${check.name}`)
  }

  step('verifying the artefact')
  const info = inspect(apk)
  log(`  ${info.packageName} ${info.versionName} (versionCode ${info.versionCode}), ${info.arch}, ${info.size} bytes`)
  log(`  sha256 ${info.sha256}`)
  // The artefact's identity, not just its version name: an APK prebuilt from a stale
  // `android/` tree installs as a second app, and one whose versionCode is not
  // `100 × versionCode + 4` names a changelog file the notes do not describe. Neither
  // failure is visible on the page afterwards, and the page cannot be unpublished.
  const expectedCode = apkCodeFor(manifest.versionCode)
  if (info.versionName !== version) die(`the APK says ${info.versionName}, package.json says ${version}`)
  if (info.packageName !== APP_ID)
    die(`the APK's package is ${info.packageName}, expected ${APP_ID} — it would install as a second app`)
  if (info.versionCode !== expectedCode)
    die(
      `the APK's versionCode is ${info.versionCode}, expected ${expectedCode} for ${manifest.versionCode} — its changelog would be the wrong file`,
    )
  if (!DRY) exec('bun', [path.join(ROOT, 'scripts', 'build-release.mjs'), `--verify-only=${apk}`])
  else log('    (the signer gate is skipped in a dry run)')

  step(`snapshotting the tracked tree into ${opts.publicDir}`)
  exec('git', ['-C', opts.publicDir, 'fetch', '--tags', '--prune', 'origin'])
  const dirty = exec('git', ['-C', opts.publicDir, 'status', '--porcelain'], { capture: true }).trim()
  if (dirty) die(`the public clone has local changes:\n${dirty}`)
  exec('git', ['-C', opts.publicDir, 'merge', '--ff-only', 'origin/main'])
  const { copied, removed } = snapshot(opts.publicDir)
  log(`    ${copied} file(s) to copy, ${removed} to remove`)
  exec('git', ['-C', opts.publicDir, 'add', '-A'])

  const staged = exec('git', ['-C', opts.publicDir, 'status', '--porcelain'], { capture: true }).trim()

  // A create that failed after the tag was pushed leaves a tag and no page. Resuming has to
  // reuse that tag and must never move it: a tag naming a different snapshot is a release
  // someone already took back, and that is a new version, not a retry.
  const tagAlreadyThere = exec('git', ['-C', opts.publicDir, 'rev-parse', '--verify', `refs/tags/${tag}`], {
    capture: true,
    allowFail: true,
  }).trim()

  if (staged) {
    exec('git', ['-C', opts.publicDir, 'commit', '-m', `NeoTube ${version}`])
  } else if (!tagAlreadyThere && !DRY) {
    die('nothing changed in the public tree — did you forget to bump the version?')
  }

  const head = exec('git', ['-C', opts.publicDir, 'rev-parse', 'HEAD'], { capture: true }).trim()
  if (tagAlreadyThere && tagAlreadyThere !== head && !DRY)
    die(
      `tag ${tag} already names ${tagAlreadyThere.slice(0, 7)}, this snapshot is ${head.slice(0, 7)} — never move a tag`,
    )
  if (tagAlreadyThere) log(`    ${tag} already names this snapshot — resuming at the release step`)

  exec('git', ['-C', opts.publicDir, 'push', 'origin', 'HEAD:main'])
  if (!tagAlreadyThere) {
    exec('git', ['-C', opts.publicDir, 'tag', tag])
    exec('git', ['-C', opts.publicDir, 'push', 'origin', tag])
  }

  step('creating the release')
  exec('gh', ['release', 'create', tag, '-R', opts.repo, '--title', `NeoTube ${version}`, '--notes-file', notes, apk])

  if (DRY) {
    log('\n  dry run: no release was created, no digest read, no audit. A real run would')
    log('  verify this block against the upload before appending it:\n')
    log(checksumsBlock(info))
    return
  }

  step('reading the digest back from the upload')
  const asset = waitForDigest(opts.repo, version)
  if (asset.name !== apkName(version)) die(`the page holds ${asset.name}, expected ${apkName(version)}`)
  if (asset.size !== info.size) die(`size differs: page ${asset.size}, disk ${info.size}`)
  if (asset.digest?.replace(/^sha256:/, '') !== info.sha256)
    die(`digest differs: page ${asset.digest}, disk ${info.sha256} — do not append checksums`)
  log(`  digest matches: ${info.sha256}`)

  step('appending the checksums block')
  fs.mkdirSync(SCRATCH, { recursive: true })
  const body = path.join(SCRATCH, `body-${version}.md`)
  fs.writeFileSync(body, composeBody(fs.readFileSync(notes, 'utf8'), info))
  exec('gh', ['release', 'edit', tag, '-R', opts.repo, '--notes-file', body])

  // The audit runs on the live pages, after publishing: it is the only check that can
  // still fail once the page exists, so it must not be skippable or moveable.
  step('auditing every published page')
  exec('bun', [path.join(ROOT, 'scripts', 'release-audit.ts'), '--signers=1'])

  const url = `https://github.com/${opts.repo}/releases/tag/${tag}`
  if (opts.announce) {
    if (!opts.summary) die('--announce needs --summary "one line"')
    step('announcing')
    const file = path.join(SCRATCH, `announce-${version}.txt`)
    fs.mkdirSync(SCRATCH, { recursive: true })
    fs.writeFileSync(file, `**NeoTube ${version}** — ${opts.summary}\n\n${url}`)
    exec('hermes', ['send', '-t', `discord:${opts.channel}`, '-f', file])
    step('reading the message back')
    verifyAnnouncement(opts.channel, url)
  } else {
    log(`\n  not announced. When you are: hermes send -t discord:${opts.channel} -f <file>`)
  }

  step('published')
  log(`  ${tag}  ${info.sha256}`)
  log(`  ${url}`)
}

if (import.meta.main) main()
