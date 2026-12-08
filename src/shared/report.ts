import type { Priority, Rule } from './policy'

// The one place this sentence lives (ADR-0002, Step 0). docs/project-brief.md
// puts it out of scope for this tool to call anything compliant, illegal or
// not approved; a report that has findings says this instead. Whatever renders
// a report imports it from here and never retypes it.
export const LEGAL_ASSESSMENT_NOTICE = 'Technical deviation confirmed. Legal assessment required.'

// The other sentence the brief requires, and the other reason to keep it here
// rather than in the screen that shows it. docs/project-brief.md names staff
// using their own AI account in a browser as traffic the gateway cannot see,
// and says the report mentions it. Every report says it, findings or none: a
// short report must not read as "nothing happened".
export const UNSEEN_TRAFFIC_NOTICE =
  'This report covers only requests that passed through the company gateway. Staff using a personal AI account in a browser are not visible to it.'

// One deviation from one rule.
//
// `rule` and `value` are the company's own wording, taken from its policy file
// (docs/formats.md section 2, last note), so it recognises the rule it wrote.
// `value` is the policy's value for that field: a list as its entries in
// brackets, comma-separated, whichever YAML style the file used, and a number
// as itself. For never_send, which fails one category at a time, it is the one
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

// What one of part C's checks returns, before the report is assembled from
// them: its findings, or the reason it could not run. The report keeps the
// findings in one sorted list and the reasons in another, so this shape is the
// input to that and does not appear in a Report.
export type CheckResult = { rule: Rule; ran: true; findings: Finding[] } | ({ ran: false } & CouldNotRun)

export type UnreadableCounts = {
  broken_json: number
  unsupported_version: number
  missing_or_wrong_field: number
  unexpected_field: number
}

// What the auditor produces and the front end displays.
//
// A check that ran and found nothing appears nowhere: that is what a short
// report means. Findings are listed once, sorted high before medium before
// low, so there is no second copy of them to disagree with the first.
export type Report =
  | {
      status: 'audited'
      schema_version: 1
      company: string
      // Sentences shown at the top of the report, under its headline, for
      // what would otherwise be misread: a period with no readable events, or
      // an empty rule list in the policy. Empty when there is nothing to warn of.
      warnings: string[]
      period: { from: string; to: string }
      events_examined: number            // readable events within the period
      unreadable_events: UnreadableCounts // across the whole log: an unreadable line has no time to filter by
      checks_run: Rule[]                 // every check that ran, with or without findings
      findings: Finding[]                // one list, sorted high before medium before low
      checks_that_could_not_run: CouldNotRun[]
    }
  | {
      status: 'policy_invalid'
      schema_version: 1
      policy_problems: string[]          // every problem the policy loader found
    }

