import { describe, expect, it } from 'vitest'
import { isUtcTimestamp } from '../../src/shared/time'

describe('a UTC timestamp', () => {
  it.each(['2026-11-22T15:03:46Z', '2026-11-22T15:03:46.123Z', '2028-02-29T00:00:00Z'])('accepts %s', (value) => {
    expect(isUtcTimestamp(value)).toBe(true)
  })

  it.each([
    '2026-11-22T15:03:46',
    '2026-11-22',
    '2026-11-22T15:03:46+01:00',
    '2026-02-29T00:00:00Z',
    '2026-11-31T00:00:00Z',
    '2026-11-22T24:00:00Z',
    ' 2026-11-22T15:03:46Z',
  ])('refuses %s', (value) => {
    expect(isUtcTimestamp(value)).toBe(false)
  })

  it('refuses what is not a string', () => {
    expect(isUtcTimestamp(1764000000000)).toBe(false)
  })
})
