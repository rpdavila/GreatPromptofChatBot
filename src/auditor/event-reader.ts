// Transcribed from docs/formats.md section 1, version 1. Local to part C until
// Step 0 (ADR-0002) merges the shared Event type; replace this one with it then.
export type Event = {
  schema_version: 1
  request_id: string
  time: string
  user: string
  destination: string
  categories: string[]
  counts: Record<string, number>
}

export type UnreadableReason =
  | 'broken_json'
  | 'unsupported_version'
  | 'missing_or_wrong_field'
  | 'unexpected_field'

export type ReadEventsResult = {
  events: Event[]
  unreadable: Record<UnreadableReason, number>
}

const EVENT_FIELD_COUNT = 7

const UTC_TIMESTAMP = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?Z$/

// Reads an event log (JSON Lines) and never stops at a bad line: each one is
// counted under a reason instead. No line number or line content is kept,
// because a bad line may be one that leaked message text.
export function readEvents(text: string): ReadEventsResult {
  const events: Event[] = []
  const unreadable: Record<UnreadableReason, number> = {
    broken_json: 0,
    unsupported_version: 0,
    missing_or_wrong_field: 0,
    unexpected_field: 0,
  }

  // Splitting on \n alone also reads CRLF files: JSON.parse treats the
  // trailing \r as whitespace.
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue
    const result = parseEventLine(line)
    if (typeof result === 'string') unreadable[result]++
    else events.push(result)
  }

  return { events, unreadable }
}

function parseEventLine(line: string): Event | UnreadableReason {
  let value: unknown
  try {
    value = JSON.parse(line)
  } catch {
    return 'broken_json'
  }
  if (!isPlainObject(value)) return 'missing_or_wrong_field'
  // Version before shape: a later version may legitimately have other fields.
  if (typeof value.schema_version === 'number' && value.schema_version !== 1) {
    return 'unsupported_version'
  }
  if (!hasEventFields(value)) return 'missing_or_wrong_field'
  // Any field beyond the seven is refused, so a leaked message text field
  // (docs/formats.md rule 1) is counted instead of passing silently.
  if (Object.keys(value).length !== EVENT_FIELD_COUNT) return 'unexpected_field'
  return value
}

function hasEventFields(value: Record<string, unknown>): value is Event {
  return (
    value.schema_version === 1 &&
    isNonEmptyString(value.request_id) &&
    isUtcTimestamp(value.time) &&
    isNonEmptyString(value.user) &&
    isNonEmptyString(value.destination) &&
    Array.isArray(value.categories) &&
    value.categories.every(isNonEmptyString) &&
    isPlainObject(value.counts) &&
    Object.values(value.counts).every((n) => typeof n === 'number' && Number.isInteger(n) && n >= 1) &&
    countsMatchCategories(value.categories, value.counts)
  )
}

function countsMatchCategories(categories: string[], counts: Record<string, unknown>): boolean {
  return (
    new Set(categories).size === categories.length &&
    Object.keys(counts).length === categories.length &&
    categories.every((category) => Object.hasOwn(counts, category))
  )
}

function isUtcTimestamp(value: unknown): boolean {
  if (typeof value !== 'string') return false
  const match = UTC_TIMESTAMP.exec(value)
  if (!match) return false
  const [year, month, day, hour, minute, second] = match.slice(1, 7).map(Number)
  // Date.UTC rolls an impossible date such as 2026-13-45 over into a later
  // real one instead of failing, so a real date is one that round-trips.
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second))
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day &&
    date.getUTCHours() === hour &&
    date.getUTCMinutes() === minute &&
    date.getUTCSeconds() === second
  )
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value !== ''
}
