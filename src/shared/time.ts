// ISO 8601 in UTC with a trailing Z, as docs/formats.md section 1 defines the
// event log's `time`. Here because two parts apply the same rule: the event
// reader (part C) to each line, and the gateway (part B) to the period an
// audit asks for (docs/contract.md section 3).
const UTC_TIMESTAMP = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?Z$/

export function isUtcTimestamp(value: unknown): boolean {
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
