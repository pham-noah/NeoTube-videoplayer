#!/usr/bin/env bun
/**
 * Every gate this repository has, in one command, in the order that fails fastest.
 *
 *   bun run check                  # tests, typecheck, format, lint the files you touched, bundle
 *   bun run check --all            # the same, plus the extension's and the desktop's programs
 *   bun run check --ci             # what CI runs: whole-tree lint, nothing written
 *   bun run check --bundle         # only build the injected script (0.6 s)
 *   bun run check --releases       # the newest release page: one APK, release-signed
 *                                  # (downloads ~62 MB, so it is opt-in and never in CI)
 *
 * Why a script and not four remembered commands: two of the four carry a rule that
 * only lives in someone's head. Lint runs on the files you touched and, under
 * `--ci`, over the whole tree with the same binary — `bunx eslint .` used to be
 * slow and noisy because it walked `desktop/out` and `extension/.output`, 14,626 of
 * its 14,785 messages; those are ignored now, so the whole tree costs 20 s and
 * reports 0 errors. `bun run bundle` is required after any content/ edit, so
 * the bundle is always built here. A `bun run typecheck` that omits test/ and
 * scripts/ is the reason a stale call site can pass every gate, so this script runs
 * the program the tsconfig declares rather than the one you remembered. Formatting
 * joined them once `prettier --write .` had run over the whole tree: before that the
 * check answered "228 files" and meant nothing.
 *
 * Nothing here is a project decision; build-release.mjs still owns releases.
 */

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dir, '..')
const argv = process.argv.slice(2)
const has = (flag) => argv.includes(flag)
const CI = has('--ci')
const ALL = has('--all')
const BUNDLE_ONLY = has('--bundle')

const win = process.platform === 'win32'
const results = []

const log = (msg = '') => process.stdout.write(`${msg}\n`)
const seconds = (ms) => `${(ms / 1000).toFixed(1)}s`

function run(label, cmd, args, opts = {}) {
  const start = Date.now()
  const res = spawnSync(cmd, args, {
    cwd: ROOT,
    stdio: opts.quiet ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    shell: win,
    ...opts,
  })
  const ms = Date.now() - start
  const ok = res.status === 0
  results.push({ label, ok, ms })
  if (!ok && opts.quiet) log((res.stdout ?? '') + (res.stderr ?? ''))
  log(`  ${ok ? 'ok  ' : 'FAIL'}  ${label}  ${seconds(ms)}`)
  return ok
}

/** Files touched in the working tree, staged or not, that eslint covers. */
function changedSources() {
  // `-uall`: without it a new directory collapses to `?? lib/new/`, which no
  // extension filter can see, so the first file in a new folder skipped lint.
  const git = spawnSync('git', ['status', '--porcelain', '-uall'], { cwd: ROOT, encoding: 'utf8', shell: win })
  const covered = /^(app|components|content|lib|states|scripts|test|plugins)\//
  return (git.stdout ?? '')
    .split(/\r?\n/)
    .map((line) => line.slice(3).trim())
    .map((file) => (file.includes(' -> ') ? file.split(' -> ')[1] : file))
    .filter((file) => /\.(ts|tsx)$/.test(file) && covered.test(file))
}

function checkBundle() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-bundle-'))
  const out = path.join(dir, 'main.bjs')
  // Same flags as `bun run bundle`, so the gate proves the bytes that ship. The size
  // floor catches a quiet regression to an unminified bundle: 236 KB unminified, 142 KB
  // minified, and this script is injected into every page the app opens.
  const ok = run(
    'bundle   the injected script builds minified',
    'bun',
    ['build', '--target', 'browser', 'content/main.ts', '--outfile', out, '--minify'],
    { quiet: true },
  )
  if (ok) {
    const size = fs.statSync(out).size
    if (size > 200_000) {
      log(`  fail      main.bjs is ${size} bytes — that is not minified`)
      fs.rmSync(dir, { recursive: true, force: true })
      return false
    }
  }
  fs.rmSync(dir, { recursive: true, force: true })
  return ok
}

log(`NeoTube gates — ${ALL ? 'app + workspaces' : 'app'}${CI ? ' (ci)' : ''}`)

if (BUNDLE_ONLY) {
  checkBundle()
} else {
  run('test      bun test', 'bun', ['test'])
  run('typecheck tsc --noEmit -p tsconfig.typecheck.json', 'bun', [
    'x',
    'tsc',
    '--noEmit',
    '-p',
    'tsconfig.typecheck.json',
  ])

  // Whole tree, always: `--check` is fast (~4 s) and a file you did not touch is
  // exactly the one a reformat would have to leave alone.
  run('format    prettier --check .', 'bun', ['x', 'prettier', '--check', '.'], { quiet: true })

  const touched = CI ? [] : changedSources()
  if (CI || touched.length > 40) {
    run('lint      whole tree', 'bun', ['run', 'lint'])
  } else if (touched.length) {
    log(`  lint      ${touched.length} touched file${touched.length === 1 ? '' : 's'}`)
    run('lint      touched files', 'bun', ['x', 'eslint', ...touched])
  } else {
    log('  skip      lint — nothing touched (pass --ci to lint the whole tree)')
  }

  checkBundle()

  if (has('--releases')) {
    // One asset, signed with the release key. A page that holds a debug build hands
    // out a file that cannot install over an existing NeoTube, so this reads the
    // newest page rather than trusting the release script's guard.
    run('releases  newest page holds one release-signed arm64 APK', 'bun', ['scripts/release-audit.ts', '--signers=1'])
  }

  if (ALL) {
    run('types     extension', 'bun', ['x', 'tsc', '--noEmit', '-p', 'extension/tsconfig.json'])
    run('types     desktop main', 'bun', [
      'x',
      'tsc',
      '--noEmit',
      '-p',
      'desktop/tsconfig.node.json',
      '--composite',
      'false',
    ])
    run('types     desktop renderer', 'bun', [
      'x',
      'tsc',
      '--noEmit',
      '-p',
      'desktop/tsconfig.web.json',
      '--composite',
      'false',
    ])
  }
}

const failed = results.filter((r) => !r.ok)
const total = results.reduce((sum, r) => sum + r.ms, 0)
log()
if (failed.length) {
  log(`${failed.length} of ${results.length} failed: ${failed.map((r) => r.label).join(', ')}`)
  process.exit(1)
}
log(`all ${results.length} passed in ${seconds(total)}`)
