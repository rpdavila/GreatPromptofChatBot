// The event log line, transcribed from docs/formats.md section 1, version 1.
// The gateway (part B) writes these; the auditor (part C) reads them.
//
// Rule 1 of that section: there is no message text field, not even a masked or
// shortened copy. Do not add one here.
export type Event = {
  schema_version: 1
  request_id: string
  time: string
  user: string
  destination: string
  categories: string[]
  counts: Record<string, number>
}
