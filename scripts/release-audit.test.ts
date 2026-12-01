/**
 * The release-page rules, tested on the shapes that actually shipped: four APKs on
 * one page, a debug build called `app-arm64-v8a-debug.apk`, and a version that does
 * not match its tag.
 */

import { describe, expect, test } from 'bun:test'
import fs from 'node:fs'
import path from 'node:path'

import { auditReleases, auditSigners, RELEASE_CERT_SHA256, type Release } from './release-audit'

const release = (tag: string, ...names: string[]): Release => ({
  tag,
  assets: names.map((name) => ({ name, size: 65_000_000 })),
})

describe('auditReleases', () => {
  test('one arm64 artefact per release is clean', () => {
    const pages = [release('v0.3.7', 'NeoTube-0.3.7-arm64-v8a.apk'), release('v0.3.6', 'NeoTube-0.3.6-arm64-v8a.apk')]
    expect(auditReleases(pages)).toEqual([])
  })

  test('a debug build beside the real one is a problem, and names the release', () => {
    const problems = auditReleases([
      release('v0.3.7', 'NeoTube-0.3.7-arm64-v8a.apk', 'app-arm64-v8a-debug.apk', 'app-foss-arm64-v8a-debug.apk'),
    ])
    expect(problems.length).toBe(3) // two per extra artefact, plus the count
    expect(problems[0]).toContain('3 APKs')
    expect(problems.join('\n')).toContain('app-arm64-v8a-debug.apk is not the arm64 release artefact')
  })

  test('a release with no APK is a problem', () => {
    expect(auditReleases([{ tag: 'v0.3.7', assets: [] }])[0]).toContain('no APK')
  })

  test('an artefact whose version disagrees with its tag is a problem', () => {
    const problems = auditReleases([release('v0.3.7', 'NeoTube-0.3.6-arm64-v8a.apk')])
    expect(problems).toEqual(['v0.3.7: NeoTube-0.3.6-arm64-v8a.apk carries a different version'])
  })

  test('the same version published twice is a problem', () => {
    const problems = auditReleases([
      release('v0.3.7', 'NeoTube-0.3.7-arm64-v8a.apk'),
      release('0.3.7', 'NeoTube-0.3.7-arm64-v8a.apk'),
    ])
    expect(problems.join('\n')).toContain('version 0.3.7 already published as v0.3.7')
  })
})

describe('auditSigners', () => {
  test('the release certificate passes and a debug one does not', () => {
    const rows = [
      { tag: 'v0.3.7', name: 'NeoTube-0.3.7-arm64-v8a.apk', signer: RELEASE_CERT_SHA256 },
      { tag: 'v0.3.6', name: 'NeoTube-0.3.6-arm64-v8a.apk', signer: 'd3a627ec7160e7f6591' },
    ]
    const problems = auditSigners(rows)
    expect(problems.length).toBe(1)
    expect(problems[0]).toContain('v0.3.6')
    expect(problems[0]).toContain('d3a627ec7160e7f6')
  })

  test('an unreadable signer counts as a problem, not a pass', () => {
    const problems = auditSigners([{ tag: 'v0.3.7', name: 'x.apk', signer: null }])
    expect(problems[0]).toContain('no readable signer')
  })
})

test('the audited digest is the one the release script signs with', () => {
  // Two copies of one fact; this keeps them from drifting apart silently.
  const script = fs.readFileSync(path.join(import.meta.dir, 'build-release.mjs'), 'utf8')
  const digest = /RELEASE_CERT_SHA256\s*=\s*'([0-9a-f]{64})'/.exec(script)?.[1]
  expect(digest).toBe(RELEASE_CERT_SHA256)
})
