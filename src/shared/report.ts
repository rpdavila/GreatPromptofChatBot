import type { Priority, Rule } from './policy'

// The one place this sentence lives (ADR-0002, Step 0). docs/project-brief.md
// puts it out of scope for this tool to call anything compliant, illegal or
// not approved; a report that has findings says this instead. Whatever renders
// a report imports it from here and never retypes it.
export const LEGAL_ASSESSMENT_NOTICE = 'Technical deviation confirmed. Legal assessment required.'

// One deviation from one rule.
//
// `rule` and `value` are the company's own wording, taken from its policy file
// (docs/formats.md section 2, last note), so it recognises the rule it wrote:
// `value` is the policy's value for that field, rendered as the policy wrote
// it. For never_send, which fails one category at a time, it is the single
// category at fault ("[iban]"); for the other rules it is the whole value
// ("[shop-ai.openai.azure.com]", "90"), because the rule is the whole value.
export type Finding = {
  rule: Rule
  value: string
  priority: Priority
  seen: string
  recommendation: string
}

// A check that could not run, and why. Never silently skipped
// (docs/project-brief.md).
export type CouldNotRun = { rule: Rule; reason: string }

// What one check returns.
export type CheckResult = { rule: Rule; ran: true; findings: Finding[] } | ({ ran: false } & CouldNotRun)

// What the auditor produces and the front end displays.
//
// A check that ran and found nothing appears nowhere: that is what a short
// report means. Findings are listed once, sorted high before medium before
// low, so there is no second copy of them to disagree with the first.
export type Report = {
  schema_version: 1
  company: string
  period: { from: string; to: string }
  events_examined: number
  unreadable_events: number
  findings: Finding[]
  checks_that_could_not_run: CouldNotRun[]
}
