import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { readEvents } from '../../src/auditor/event-reader'

function sample(name: string): string {
  return readFileSync(new URL(`../../samples/${name}`, import.meta.url), 'utf8')
}

const VALID = {
  schema_version: 1,
  request_id: 'd4417e08',
  time: '2026-11-22T15:03:46Z',
  user: 'staff-03',
  destination: 'shop-ai.openai.azure.com',
  categories: ['iban'],
  counts: { iban: 1 },
}

function lineWith(changes: Record<string, unknown>): string {
  return JSON.stringify({ ...VALID, ...changes })
}

const NONE = { broken_json: 0, unsupported_version: 0, missing_or_wrong_field: 0, unexpected_field: 0 }

describe('readEvents', () => {
  it('reads every event of the valid sample', () => {
    const result = readEvents(sample('events.example.jsonl'))
    expect(result.events).toHaveLength(7)
    expect(result.events[3]).toEqual(VALID)
    expect(result.unreadable).toEqual(NONE)
  })

  it('counts the broken line and the unsupported version of the invalid sample', () => {
    const result = readEvents(sample('events.invalid.example.jsonl'))
    expect(result.events.map((e) => e.request_id)).toEqual(['11aa22bb'])
    expect(result.unreadable).toEqual({ ...NONE, broken_json: 1, unsupported_version: 1 })
  })

  it('reads a CRLF file the same as an LF file', () => {
    const lf = sample('events.example.jsonl')
    expect(readEvents(lf.replace(/\r?\n/g, '\r\n'))).toEqual(readEvents(lf.replace(/\r\n/g, '\n')))
  })

  it('returns nothing for empty input and skips blank lines', () => {
    expect(readEvents('')).toEqual({ events: [], unreadable: NONE })
    expect(readEvents(`\n${JSON.stringify(VALID)}\n  \n\n`).events).toHaveLength(1)
  })

  it('accepts fractional seconds, as Date.toISOString() writes them', () => {
    expect(readEvents(lineWith({ time: '2026-11-22T15:03:46.123Z' })).events).toHaveLength(1)
  })

  it('accepts what docs/formats.md allows, such as a zero count and an empty user', () => {
    expect(readEvents(lineWith({ user: '', counts: { iban: 0 } })).events).toHaveLength(1)
    expect(readEvents(lineWith({ categories: ['iban', 'iban'], counts: { iban: 2 } })).events).toHaveLength(1)
  })

  it('counts an extra field, such as leaked message text, as unexpected_field', () => {
    const result = readEvents(lineWith({ text: 'my IBAN is ...' }))
    expect(result).toEqual({ events: [], unreadable: { ...NONE, unexpected_field: 1 } })
  })

  const wrongLines: [string, string][] = [
    ['an array', '[]'],
    ['null', 'null'],
    ['a number', '5'],
    ['a missing field', JSON.stringify({ ...VALID, user: undefined })],
    ['a count that is a string', lineWith({ counts: { iban: '1' } })],
    ['a time without Z', lineWith({ time: '2026-11-22T15:03:46' })],
    ['a time that is not a calendar date', lineWith({ time: '2026-13-45T25:61:00Z' })],
    ['a day the month does not have', lineWith({ time: '2026-02-30T10:00:00Z' })],
    ['counts keys that differ from categories', lineWith({ counts: { email: 1 } })],
    ['a counts key missing from categories', lineWith({ counts: { iban: 1, email: 1 } })],
  ]

  it.each(wrongLines)('counts %s as missing_or_wrong_field', (_, line) => {
    expect(readEvents(line)).toEqual({ events: [], unreadable: { ...NONE, missing_or_wrong_field: 1 } })
  })
})
