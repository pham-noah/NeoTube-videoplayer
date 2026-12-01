/**
 * Check the release pages, not the intentions behind them.
 *
 * Up to 0.3.7 every release carried the debug-signed APKs that CI produced next to
 * the real one. Those files cannot install over an existing NeoTube
 * (INSTALL_FAILED_UPDATE_INCOMPATIBLE), so a page holding one hands people a
 * download that fails — and the in-app updater could pick it. Deleting them once
 * fixes that day; the rule has to be checkable afterwards, because the next
 * `gh release create` is a hand-typed command.
 *
 *   bun scripts/release-audit.ts                # names, count and version per release
 *   bun scripts/release-audit.ts --signers      # download each APK and read its cert
 *   bun scripts/release-audit.ts --signers=3    # the newest three only
 *
 * The pure half (`auditReleases`, `auditSigners`) takes the parsed `gh api` JSON so
 * the rules are testable without the network.
 */

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/** The key that has signed every published build; `build-release.mjs` holds the
 *  same digest and a test keeps the two honest. A debug certificate here means the
 *  file cannot install over a shipped copy. */
export const RELEASE_CERT_SHA256 = 'b9445bef8c830ccff4bcb4eb86ece37f1517f7e6c5a45078e6af692530caebc4'

/** The only artefact a release may hold. Anything else on the page is a mistake. */
const APK_ASSET = /^NeoTube-(\d+\.\d+\.\d+)-arm64-v8a\.apk$/

export type Asset = { name: string; size: number }
export type Release = { tag: string; assets: Asset[] }
export type SignerRow = { tag: string; name: string; signer: string | null }

const versionOfTag = (tag: string) => tag.replace(/^v/, '')

/** Everything wrong with the shape of the pages, in the order it was found. */
export function auditReleases(releases: Release[]): string[] {
  const problems: string[] = []
  const seen = new Map<string, string>()

  for (const release of releases) {
    const apks = release.assets.filter((a) => a.name.toLowerCase().endsWith('.apk'))
    if (!apks.length) {
      problems.push(`${release.tag}: no APK at all`)
      continue
    }
    if (apks.length > 1) {
      const names = apks.map((a) => a.name).join(', ')
      problems.push(`${release.tag}: ${apks.length} APKs (${names}) — a release holds one`)
    }
    for (const asset of apks) {
      const match = APK_ASSET.exec(asset.name)
      if (!match) {
        problems.push(`${release.tag}: ${asset.name} is not the arm64 release artefact`)
        continue
      }
      if (match[1] !== versionOfTag(release.tag)) {
        problems.push(`${release.tag}: ${asset.name} carries a different version`)
      }
      const owner = seen.get(match[1])
      if (owner) problems.push(`${release.tag}: version ${match[1]} already published as ${owner}`)
      else seen.set(match[1], release.tag)
    }
  }

  return problems
}

/** Which downloaded artefacts are not signed with the release key. */
export function auditSigners(rows: SignerRow[], expected = RELEASE_CERT_SHA256): string[] {
  return rows
    .filter((row) => row.signer !== expected)
    .map(
      (row) =>
        `${row.tag}: ${row.name} ${row.signer ? `is signed by ${row.signer.slice(0, 16)}…` : 'has no readable signer'}`,
    )
}

// ---------------------------------------------------------------- plumbing

const log = (msg = '') => process.stdout.write(`${msg}\n`)

function run(cmd: string, args: string[]) {
  const res = spawnSync(cmd, args, {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    shell: process.platform === 'win32',
  })
  if (res.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed\n${res.stderr || res.stdout}`)
  return res.stdout ?? ''
}

function fetchReleases(repo: string): Release[] {
  const raw = run('gh', ['api', `repos/${repo}/releases?per_page=100`])
  const parsed = JSON.parse(raw) as { tag_name: string; assets: { name: string; size: number }[] }[]
  return parsed.map((r) => ({ tag: r.tag_name, assets: r.assets.map((a) => ({ name: a.name, size: a.size })) }))
}

function newestBuildTools(): string {
  const home = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    path.join(os.homedir(), 'AppData/Local/Android/Sdk'),
  ]
    .filter((dir): dir is string => Boolean(dir))
    .find((dir) => fs.existsSync(path.join(dir, 'build-tools')))
  if (!home) throw new Error('no Android SDK: set ANDROID_HOME to read APK signatures')
  const base = path.join(home, 'build-tools')
  const versions = fs
    .readdirSync(base)
    .filter((v) => /^\d+\.\d+\.\d+$/.test(v))
    .sort((a, b) => {
      const pa = a.split('.').map(Number)
      const pb = b.split('.').map(Number)
      for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i]
      return 0
    })
  if (!versions.length) throw new Error(`no build-tools under ${base}`)
  return path.join(base, versions.at(-1)!)
}

function readSigner(apk: string, apksigner: string): string | null {
  const out = run(apksigner, ['verify', '--print-certs', apk])
  // Older build-tools word it "Signer #1 certificate SHA-256 digest", newer ones
  // "V2 Signer: certificate SHA-256 digest"; both end in the same digest.
  return /(?:Signer #1|V\d+ Signer): certificate SHA-256 digest: ([0-9a-f]+)/i.exec(out)?.[1].toLowerCase() ?? null
}

function verifySigners(repo: string, releases: Release[]): string[] {
  const apksigner = path.join(newestBuildTools(), process.platform === 'win32' ? 'apksigner.bat' : 'apksigner')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-signers-'))
  const rows: SignerRow[] = []
  try {
    for (const release of releases) {
      for (const asset of release.assets.filter((a) => a.name.toLowerCase().endsWith('.apk'))) {
        run('gh', ['release', 'download', release.tag, '-R', repo, '-p', asset.name, '-D', dir, '--clobber'])
        const file = path.join(dir, asset.name)
        const signer = readSigner(file, apksigner)
        rows.push({ tag: release.tag, name: asset.name, signer })
        log(`  ${release.tag.padEnd(9)} ${asset.name.padEnd(30)} ${signer ? `${signer.slice(0, 16)}…` : 'unreadable'}`)
        fs.rmSync(file, { force: true })
      }
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
  return auditSigners(rows)
}

function main() {
  const argv = process.argv.slice(2)
  const repo = argv.find((a) => a.startsWith('--repo='))?.slice(7) ?? 'pham-noah/NeoTube-videoplayer'
  const signerFlag = argv.find((a) => a.startsWith('--signers'))
  const limit = signerFlag?.includes('=') ? Number(signerFlag.split('=')[1]) : signerFlag ? Infinity : 0

  const all = fetchReleases(repo)
  log(`${repo} — ${all.length} releases`)
  const problems = auditReleases(all)
  for (const release of all) {
    const apks = release.assets.filter((a) => a.name.toLowerCase().endsWith('.apk'))
    log(
      `  ${release.tag.padEnd(9)} ${apks.length} apk  ${apks.map((a) => `${a.name} ${(a.size / 1048576).toFixed(0)}MB`).join(', ')}`,
    )
  }

  const signerProblems = limit ? verifySigners(repo, Number.isFinite(limit) ? all.slice(0, limit) : all) : []

  const failed = [...problems, ...signerProblems]
  log()
  if (failed.length) {
    for (const problem of failed) log(`  FAIL ${problem}`)
    process.exit(1)
  }
  log(`  ok   every release holds exactly one arm64 APK${limit ? ', signed with the release key' : ''}`)
}

if (import.meta.main) main()
