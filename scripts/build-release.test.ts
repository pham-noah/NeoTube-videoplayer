/**
 * The two hazard guards in `build-release.mjs`, tested without running a release.
 *
 * Both exist because of one failure: a Gradle daemon keeps the directory it was
 * started in, `expo prebuild --clean` cannot delete `android/` while that daemon
 * holds files there, and what survives is stamped with the old root. Every codegen
 * task then dies with "this and base files have different roots" -- which looks
 * like a broken tree, is not one, and cost a long session to diagnose once.
 */

import { beforeAll, expect, test } from 'bun:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

type Release = {
  clearStaleBuildRoots: (opts: { mirror: string }) => string[]
  stopGradleDaemons: (opts: { mirror: string }) => boolean
}

let release: Release

beforeAll(async () => {
  // Imported as a string: the release script is plain ESM with no declaration file,
  // and a static import would make this file a typecheck liability in the app program.
  release = await import('./build-release.mjs' as string)
})

const win = process.platform === 'win32'

function scratch() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'nt-build-release-'))
}

/** A mirror tree as a previous build leaves it: generated output under a foreign root. */
function mirrorWithBuildOutput() {
  const dir = scratch()
  for (const rel of [
    'android/build',
    'android/app/build',
    'android/app/.cxx',
    'android/.gradle',
    'node_modules/react-native/android/build',
    'node_modules/@react-native/gradle-plugin/android/build',
    'components',
  ]) {
    fs.mkdirSync(path.join(dir, rel), { recursive: true })
  }
  fs.writeFileSync(path.join(dir, 'components/keep.ts'), 'export const keep = 1\n')
  return dir
}

test('clears every directory a previous build root left behind, and nothing else', () => {
  const mirror = mirrorWithBuildOutput()

  const removed = release.clearStaleBuildRoots({ mirror }).map((rel) => rel.split(path.sep).join('/'))

  expect(removed.sort()).toEqual(
    [
      'android/.gradle',
      'android/app/.cxx',
      'android/app/build',
      'android/build',
      'node_modules/@react-native/gradle-plugin/android/build',
      'node_modules/react-native/android/build',
    ].sort(),
  )
  for (const rel of removed) expect(fs.existsSync(path.join(mirror, rel))).toBe(false)
  expect(fs.existsSync(path.join(mirror, 'components/keep.ts'))).toBe(true)
})

test('a second pass finds nothing to clear', () => {
  const mirror = mirrorWithBuildOutput()
  release.clearStaleBuildRoots({ mirror })
  expect(release.clearStaleBuildRoots({ mirror })).toEqual([])
})

test('stops the daemons through the wrapper the mirror already has', () => {
  const mirror = scratch()
  const android = path.join(mirror, 'android')
  fs.mkdirSync(android, { recursive: true })
  const marker = path.join(mirror, 'stopped.txt')
  const wrapper = path.join(android, win ? 'gradlew.bat' : 'gradlew')
  fs.writeFileSync(wrapper, win ? `@echo off\r\necho %* > "${marker}"\r\n` : `#!/bin/sh\necho "$@" > "${marker}"\n`, {
    mode: 0o755,
  })

  expect(release.stopGradleDaemons({ mirror })).toBe(true)
  expect(fs.readFileSync(marker, 'utf8').trim()).toBe('--stop')
})

test('has nothing to stop before the first build', () => {
  expect(release.stopGradleDaemons({ mirror: scratch() })).toBe(false)
})
