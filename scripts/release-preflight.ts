#!/usr/bin/env bun
/**
 * Release preflight — the checks that belong before the build, not after the tag.
 *
 * A release costs eighteen minutes of Gradle and publishes a page that cannot be
 * unpublished. Every way this pipeline has actually failed was visible in the tree in
 * under a second: notes prettier rewrites (which then fails CI on the tag), a changelog
 * code that does not match the APK, a tag that already exists, a snapshot taken from a
 * HEAD that was never pushed. So the rules live here as pure functions over parsed state,
 * the CLI only reads files and asks `gh`, and the tests pin the arithmetic so nobody
 * re-derives `100 × versionCode + 4` from memory during a release.
 *
 *   bun scripts/release-preflight.ts            # local checks on the working tree
 *   bun scripts/release-preflight.ts --remote   # also ask GitHub for tag and release
 *   bun scripts/release-preflight.ts --report   # print failures but exit 0 (dry runs)
 */

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

export const RELEASE_REPO = 'pham-noah/NeoTube-videoplayer'
export const CHANGELOG_DIR = 'metadata/en-US/changelogs'
/** Play caps a changelog at 500 characters; the GitHub release page has no such limit. */
export const CHANGELOG_PLAY_LIMIT = 500

export const notesPath = (version: string) => `docs/release-notes-${version}.md`
export const changelogPath = (code: number) => `${CHANGELOG_DIR}/${code}.txt`
export const apkName = (version: string) => `NeoTube-${version}-arm64-v8a.apk`

/** The changelog file name doubles as the APK's versionCode: 0.3.8 / 98 → 9804.
 *  The `04` suffix is the arm64 ABI, the `× 100` leaves room for ABI variants. */
export function apkCodeFor(versionCode: number): number {
  return versionCode * 100 + 4
}

export type Check = { name: string; ok: boolean; detail: string }

const pass = (name: string, detail: string): Check => ({ name, ok: true, detail })
const fail = (name: string, detail: string): Check => ({ name, ok: false, detail })

export type Manifest = { version: string; versionCode: number; buildNumber: string }

/** Throws rather than returning a half-valid manifest: every downstream path derives a
 *  file name from these three values, so a bad one must stop the release here. */
export function parseManifest(raw: string): Manifest {
  const pkg = JSON.parse(raw) as Record<string, unknown>
  const version = pkg.version
  const versionCode = pkg.versionCode
  const buildNumber = pkg.buildNumber

  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version))
    throw new Error(`version must be semver, got ${JSON.stringify(version)}`)
  if (typeof versionCode !== 'number' || !Number.isInteger(versionCode) || versionCode < 1)
    throw new Error(`versionCode must be a positive integer, got ${JSON.stringify(versionCode)}`)
  if (typeof buildNumber !== 'string' || !buildNumber.trim())
    throw new Error(`buildNumber must be a non-empty string, got ${JSON.stringify(buildNumber)}`)

  return { version, versionCode, buildNumber }
}

export function checkChangelog(code: number, exists: boolean, text: string): Check {
  const name = changelogPath(code)
  if (!exists) return fail(name, 'missing — the in-app updater reads this text')
  const chars = text.trim().length
  if (!chars) return fail(name, 'empty')
  if (chars > CHANGELOG_PLAY_LIMIT)
    return pass(name, `${chars} chars — fine for GitHub, over Play's ${CHANGELOG_PLAY_LIMIT}`)
  return pass(name, `${chars} chars`)
}

export function checkNotes(version: string, exists: boolean, text: string): Check {
  const name = notesPath(version)
  if (!exists) return fail(name, 'missing — the release page body comes from this file')
  if (!text.trim()) return fail(name, 'empty')
  if (/^##\s+Checksums\b/m.test(text))
    return fail(name, 'already has a Checksums block — publishing appends one, a second would duplicate it')
  return pass(name, `${text.trimEnd().split('\n').length} lines`)
}

/** Prettier rewrites the notes file, so CI's `format` job rejects it and the failure lands
 *  on the tag's own run. That is a 40-second defect with a permanent red check beside the
 *  tag, and the fix is to ask prettier before the build instead of after. */
export function checkNotesFormat(version: string, prettierOk: boolean): Check {
  const name = `format ${notesPath(version)}`
  return prettierOk
    ? pass(name, 'prettier is happy')
    : fail(name, 'prettier --check rejects it — run bunx prettier --write on it')
}

export function checkClean(porcelain: string): Check {
  const dirty = porcelain.trim()
  const name = 'working tree'
  if (!dirty) return pass(name, 'clean')
  const files = dirty.split('\n')
  return fail(name, `${files.length} uncommitted path(s): ${files[0]}`)
}

/** The snapshot is copied from tracked files, so an unpushed HEAD ships source the
 *  repository cannot reproduce. `null` means "not asked" — a local-only run. */
export function checkPushed(local: string | null, remote: string | null): Check {
  const name = 'pushed'
  if (!local || !remote) return pass(name, 'not checked (local run)')
  if (local === remote) return pass(name, `HEAD ${local.slice(0, 7)} is on origin/main`)
  return fail(name, `HEAD ${local.slice(0, 7)} ≠ origin/main ${remote.slice(0, 7)}`)
}

/** `null` means the remote was not asked. Publishing twice overwrites an asset and
 *  invalidates a digest already printed on the page, so both must be absent. */
export function checkFresh(tagExists: boolean | null, releaseExists: boolean | null): Check {
  const name = 'tag free'
  if (tagExists === null || releaseExists === null) return pass(name, 'not checked (local run)')
  if (tagExists) return fail(name, 'the tag already exists — cut a new version, never move one')
  if (releaseExists) return fail(name, 'a release page already exists for this version')
  return pass(name, 'no tag, no release')
}

export type ApkInfo = {
  sha256: string
  size: number
  arch: string
  packageName: string
  versionCode: number
  minSdk: string
}

/** Appended to the page after the digest is read back. Indented rather than fenced to
 *  match every earlier page (v0.3.0–v0.3.8); parity across pages beats prettier here,
 *  and the body never enters the repo where prettier could see it. */
export function checksumsBlock(info: ApkInfo): string {
  const pad = (label: string) => `    ${label.padEnd(8)}`
  return [
    '## Checksums',
    '',
    `${pad('sha256')}${info.sha256}`,
    `${pad('size')}${info.size} bytes`,
    `${pad('arch')}${info.arch}`,
    `${pad('build')}${info.packageName}, versionCode ${info.versionCode}`,
    `${pad('minSdk')}${info.minSdk}`,
    '',
  ].join('\n')
}

/** The body a published page should carry: the notes, then exactly one checksums block. */
export function composeBody(notes: string, info: ApkInfo): string {
  return `${notes.trimEnd()}\n\n${checksumsBlock(info)}`
}

// ---------------------------------------------------------------------- filesystem

function readOr(root: string, rel: string): string | null {
  try {
    return fs.readFileSync(path.join(root, rel), 'utf8')
  } catch {
    return null
  }
}

function sh(cmd: string, args: string[], cwd?: string): { out: string; code: number } {
  const res = spawnSync(cmd, args, { encoding: 'utf8', cwd })
  return { out: `${res.stdout ?? ''}${res.stderr ?? ''}`, code: res.status ?? 1 }
}

/** A 404 is a fact ("absent"). Anything else — expired auth, a rate limit, no network — is a
 *  failure to ask, and the caller has to refuse to publish blind rather than read it as a
 *  green light. */
type Probe = { answered: true; exists: boolean } | { answered: false; reason: string }

function ghExists(apiPath: string): Probe {
  const res = sh('gh', ['api', apiPath])
  if (res.code === 0) return { answered: true, exists: true }
  if (/HTTP 404|Not Found/i.test(res.out)) return { answered: true, exists: false }
  return { answered: false, reason: res.out.trim().split('\n')[0] || `gh exited ${res.code}` }
}

export function runPreflight(root: string, opts: { remote?: boolean; resume?: boolean } = {}): Check[] {
  const checks: Check[] = []
  let version = ''

  try {
    const raw = readOr(root, 'package.json')
    if (raw === null) throw new Error('package.json not found')
    const manifest = parseManifest(raw)
    version = manifest.version
    const code = apkCodeFor(manifest.versionCode)
    checks.push(
      pass(
        'manifest',
        `${manifest.version} / versionCode ${manifest.versionCode} / build ${manifest.buildNumber} → APK code ${code}`,
      ),
    )

    const changelog = readOr(root, changelogPath(code))
    checks.push(checkChangelog(code, changelog !== null, changelog ?? ''))

    const notes = readOr(root, notesPath(version))
    checks.push(checkNotes(version, notes !== null, notes ?? ''))

    if (notes !== null) {
      // Prettier has to look at the file in `root`, not in whatever directory the caller
      // happens to be in: the tests run this against a fixture tree.
      const fmt = sh('bun', ['x', 'prettier', '--check', notesPath(version)], root)
      checks.push(checkNotesFormat(version, fmt.code === 0))
    }
  } catch (err) {
    checks.push(fail('manifest', (err as Error).message))
  }

  const status = sh('git', ['-C', root, 'status', '--porcelain'])
  checks.push(checkClean(status.out))

  if (opts.remote) {
    const local = sh('git', ['-C', root, 'rev-parse', 'HEAD'])
    const remote = sh('git', ['-C', root, 'ls-remote', 'origin', 'refs/heads/main'])
    const localSha = local.code === 0 ? local.out.trim() : ''
    const remoteSha = remote.code === 0 ? (remote.out.split('\t')[0] ?? '').trim() : ''
    // `checkPushed` reads `null` as "the remote was not asked". A run that did ask and got
    // nothing back is the case that has to stop the release, not sail through it.
    checks.push(
      localSha && remoteSha
        ? checkPushed(localSha, remoteSha)
        : fail(
            'pushed',
            `could not read HEAD or origin/main (${(localSha ? remote : local).out.trim().split('\n')[0]}) — refusing to publish blind`,
          ),
    )
    if (version) {
      const tag = ghExists(`repos/${RELEASE_REPO}/git/ref/tags/v${version}`)
      const page = ghExists(`repos/${RELEASE_REPO}/releases/tags/v${version}`)
      if (!tag.answered || !page.answered) {
        const reason = !tag.answered ? tag.reason : !page.answered ? page.reason : ''
        checks.push(fail('tag free', `gh could not answer: ${reason} — refusing to publish blind`))
      } else if (opts.resume && tag.exists && !page.exists) {
        // A create that failed after the tag was pushed leaves exactly this state. Resuming
        // reuses the tag; the tag step proves it names this snapshot and refuses to move it.
        checks.push(pass('tag free', 'the tag already names a snapshot with no page — resuming'))
      } else {
        checks.push(checkFresh(tag.exists, page.exists))
      }
    }
  }

  return checks
}

async function main() {
  const argv = process.argv.slice(2)
  const remote = argv.includes('--remote')
  const reportOnly = argv.includes('--report')
  const unknown = argv.filter((a) => !['--remote', '--report'].includes(a))
  if (unknown.length) {
    console.error(`unknown argument: ${unknown[0]} (try --remote, --report)`)
    process.exit(2)
  }

  const root = path.resolve(import.meta.dir, '..')
  const checks = runPreflight(root, { remote })
  const width = Math.max(...checks.map((c) => c.name.length))

  console.log(`\nrelease preflight  ${root}${remote ? '  (with GitHub)' : ''}\n`)
  for (const c of checks) console.log(`  ${c.ok ? 'ok  ' : 'FAIL'}  ${c.name.padEnd(width)}  ${c.detail}`)

  const failed = checks.filter((c) => !c.ok)
  if (!failed.length) {
    console.log('\n  ready to build and publish.\n')
    return
  }
  console.log(`\n  ${failed.length} check(s) failed. Do not build yet.\n`)
  if (!reportOnly) process.exit(1)
}

if (import.meta.main) main()
