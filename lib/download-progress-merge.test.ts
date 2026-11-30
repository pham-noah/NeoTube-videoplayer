import { describe, expect, test } from 'bun:test'
import { progressWrite } from './download-progress-merge'

describe('progressWrite', () => {
  test('writes both fields in one go when a line carries both', () => {
    const next = progressWrite(
      { progressLine: '', progress: 0 },
      { line: '[download]  42.0% of 10MiB', progress: 42 },
    )
    expect(next).toEqual({ progressLine: '[download]  42.0% of 10MiB', progress: 42 })
  })

  test('a line with no percent only touches the line', () => {
    expect(progressWrite({ progressLine: '', progress: 42 }, { line: '[download] Destination: a.mp4' })).toEqual({
      progressLine: '[download] Destination: a.mp4',
    })
  })

  test('a repeated line and an unchanged percent write nothing', () => {
    expect(
      progressWrite(
        { progressLine: '[download]  42.0% of 10MiB', progress: 42 },
        { line: '[download]  42.0% of 10MiB', progress: 42 },
      ),
    ).toBeNull()
  })

  test('an empty line does not clear the last progress line', () => {
    expect(progressWrite({ progressLine: 'keep me', progress: 10 }, { line: '', progress: 11 })).toEqual({
      progress: 11,
    })
  })
})
