import { describe, expect, test } from 'bun:test'

import {
  apkCodeFor,
  changelogPath,
  checkChangelog,
  checkClean,
  checkFresh,
  checkNotes,
  checkNotesFormat,
  checkPushed,
  checksumsBlock,
  composeBody,
  notesPath,
  parseManifest,
  type ApkInfo,
} from './release-preflight'

const realManifest = JSON.stringify({ name: 'neotube', version: '0.3.9', versionCode: 99, buildNumber: '99' })

const sampleApk: ApkInfo = {
  sha256: 'a'.repeat(64),
  size: 65238997,
  arch: 'arm64-v8a',
  packageName: 'dev.neotube.app',
  versionCode: 9804,
  minSdk: '24',
}

describe('apkCodeFor', () => {
  // The changelog file name is the APK code; getting this wrong silently ships the
  // previous release's notes, so it is pinned rather than computed in three places.
  test('is 100 × versionCode + 4', () => {
    expect(apkCodeFor(98)).toBe(9804)
    expect(apkCodeFor(97)).toBe(9704)
    expect(apkCodeFor(100)).toBe(10004)
  })

  test('derives the changelog path from the manifest versionCode', () => {
    expect(changelogPath(apkCodeFor(98))).toBe('metadata/en-US/changelogs/9804.txt')
    expect(notesPath('0.3.8')).toBe('docs/release-notes-0.3.8.md')
  })
})

describe('parseManifest', () => {
  test('reads the three fields the release derives names from', () => {
    expect(parseManifest(realManifest)).toEqual({ version: '0.3.9', versionCode: 99, buildNumber: '99' })
  })

  test('rejects a version that is not plain semver', () => {
    expect(() => parseManifest(JSON.stringify({ version: '0.3.9-beta', versionCode: 99, buildNumber: '99' }))).toThrow(
      /semver/,
    )
  })

  test('rejects a missing or fractional versionCode', () => {
    expect(() => parseManifest(JSON.stringify({ version: '0.3.9', buildNumber: '99' }))).toThrow(/versionCode/)
    expect(() => parseManifest(JSON.stringify({ version: '0.3.9', versionCode: 99.5, buildNumber: '99' }))).toThrow(
      /versionCode/,
    )
  })

  test('rejects an empty buildNumber', () => {
    expect(() => parseManifest(JSON.stringify({ version: '0.3.9', versionCode: 99, buildNumber: ' ' }))).toThrow(
      /buildNumber/,
    )
  })
})

describe('checkChangelog', () => {
  test('fails when the file for this APK code is absent', () => {
    const check = checkChangelog(9904, false, '')
    expect(check.ok).toBe(false)
    expect(check.detail).toMatch(/missing/)
  })

  test('fails on whitespace only', () => {
    expect(checkChangelog(9904, true, '\n  \n').ok).toBe(false)
  })

  test('passes and reports the length', () => {
    const check = checkChangelog(9904, true, 'Fixed the updater.')
    expect(check.ok).toBe(true)
    expect(check.detail).toBe('18 chars')
  })

  test('passes but flags Play length, because the store listing is the tighter limit', () => {
    const check = checkChangelog(9904, true, 'x'.repeat(600))
    expect(check.ok).toBe(true)
    expect(check.detail).toMatch(/over Play's 500/)
  })
})

describe('checkNotes', () => {
  test('fails when the notes file for this version is absent', () => {
    expect(checkNotes('0.3.9', false, '').detail).toMatch(/missing/)
  })

  test('fails on an empty file', () => {
    expect(checkNotes('0.3.9', true, '   ').ok).toBe(false)
  })

  test('fails when a checksums block is already there', () => {
    const check = checkNotes('0.3.9', true, 'notes\n\n## Checksums\n\n    sha256  abc\n')
    expect(check.ok).toBe(false)
    expect(check.detail).toMatch(/duplicate/)
  })

  test('passes and counts lines', () => {
    const check = checkNotes('0.3.9', true, '# 0.3.9\n\nTwo lines.\n')
    expect(check.ok).toBe(true)
    expect(check.detail).toBe('3 lines')
  })
})

describe('checkNotesFormat', () => {
  test('names the failure as the thing that reddens CI on the tag', () => {
    const check = checkNotesFormat('0.3.9', false)
    expect(check.ok).toBe(false)
    expect(check.detail).toMatch(/prettier --check/)
  })

  test('passes when prettier accepts the file', () => {
    expect(checkNotesFormat('0.3.9', true).ok).toBe(true)
  })
})

describe('checkClean', () => {
  test('passes on empty porcelain output', () => {
    expect(checkClean('').ok).toBe(true)
  })

  test('names the first dirty path', () => {
    const check = checkClean(' M eslint.config.js\n?? notes.md\n')
    expect(check.ok).toBe(false)
    expect(check.detail).toContain('2 uncommitted path(s)')
    expect(check.detail).toContain('eslint.config.js')
  })
})

describe('checkPushed', () => {
  test('skips when the remote was not asked', () => {
    expect(checkPushed(null, null).ok).toBe(true)
    expect(checkPushed(null, null).detail).toMatch(/not checked/)
  })

  test('compares HEAD with origin/main', () => {
    expect(checkPushed('abc1234', 'abc1234').ok).toBe(true)
    const check = checkPushed('abc1234', 'def5678')
    expect(check.ok).toBe(false)
    expect(check.detail).toContain('abc1234')
  })
})

describe('checkFresh', () => {
  test('requires both the tag and the page to be absent', () => {
    expect(checkFresh(false, false).ok).toBe(true)
  })

  test('refuses to reuse an existing tag', () => {
    const check = checkFresh(true, false)
    expect(check.ok).toBe(false)
    expect(check.detail).toMatch(/never move one/)
  })

  test('refuses to overwrite a published page', () => {
    expect(checkFresh(false, true).detail).toMatch(/already exists/)
  })

  test('skips when the remote was not asked', () => {
    expect(checkFresh(null, null).ok).toBe(true)
  })
})

describe('checksumsBlock', () => {
  test('matches the shape every published page already carries', () => {
    expect(checksumsBlock(sampleApk)).toBe(
      [
        '## Checksums',
        '',
        '    sha256  ' + 'a'.repeat(64),
        '    size    65238997 bytes',
        '    arch    arm64-v8a',
        '    build   dev.neotube.app, versionCode 9804',
        '    minSdk  24',
        '',
      ].join('\n'),
    )
  })
})

describe('composeBody', () => {
  test('puts the notes first and exactly one checksums block last', () => {
    const body = composeBody('# 0.3.9\n\nSomething fixed.\n\n', sampleApk)
    expect(body.startsWith('# 0.3.9\n\nSomething fixed.\n\n## Checksums')).toBe(true)
    expect(body.match(/## Checksums/g)).toHaveLength(1)
    expect(body.endsWith('\n')).toBe(true)
  })
})
