import { PRIORITIES, type Priority, type Rule } from '../shared/policy'
import type { Finding, Report } from '../shared/report'

// The report the auditor could build. The other kind, policy_invalid, has no
// period, counts or findings to summarise: the screen lists its problems.
export type AuditedReport = Extract<Report, { status: 'audited' }>

// The sentences the report screen puts above the findings. They are here and
// not in the screen because counting has rules - one request, two requests,
// none unreadable - and a rule with cases belongs where it can be tested.

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`
}

// A period's end is not included (src/auditor/report-builder.ts keeps events
// before it), so the day shown last is the day of the last millisecond
// included: 2026-11-01T00:00:00Z to 2026-12-03T00:00:00Z reads "2026-11-01 to
// 2026-12-02", the dates the form was given. A period inside one day is that
// day alone, since "2026-12-01 to 2026-12-01" reads like a typo.
function days(period: AuditedReport['period']): string {
  const first = period.from.slice(0, 10)
  const last = new Date(Date.parse(period.to) - 1).toISOString().slice(0, 10)
  return first === last ? first : `${first} to ${last}`
}

// The period the report says it covers, which is not necessarily the period
// that was asked for: a gateway may answer for another period, as the stand-in
// does. The screen shows what the report audited, never what it sent.
export function periodOf(report: AuditedReport): string {
  return days(report.period)
}

// Said only when the two differ, so a report over another period is not read
// as the answer to the dates on the form.
export function askedPeriodOf(report: AuditedReport, asked: AuditedReport['period']): string | null {
  if (report.period.from === asked.from && report.period.to === asked.to) return null
  return `You asked for ${days(asked)}. This report covers ${periodOf(report)}.`
}

// The reader counts unreadable lines per reason; the summary needs only the
// total, and a total above zero is never hidden.
export function readableOf(report: AuditedReport): string {
  const unreadable = Object.values(report.unreadable_events).reduce((sum, n) => sum + n, 0)
  if (unreadable === 0) return 'Every line readable'
  return `${count(unreadable, 'line', 'lines')} in the event log could not be read`
}

// The warnings sit under Data limitations, below the findings; this line keeps
// them next to the numbers they qualify, so a "0" is never read alone.
export function warningsPointerOf(report: AuditedReport): string | null {
  const n = report.warnings.length
  if (n === 0) return null
  return `${n === 1 ? '1 warning affects' : `${n} warnings affect`} this result:`
}

// "No deviation found" and not "compliant": docs/project-brief.md puts the
// legal judgement out of scope, so the screen reports what was seen and never
// gives the company a verdict on itself.
// A check that could not run is named in the headline too: "No deviation
// found" alone reads as "everything was checked and passed".
export function findingsOf(report: AuditedReport): string {
  const found = report.findings.length === 0
    ? 'No deviation found'
    : `${count(report.findings.length, 'deviation', 'deviations')} found`
  const notRun = report.checks_that_could_not_run.length
  if (notRun === 0) return found
  return `${found} in the checks that ran. ${count(notRun, 'check', 'checks')} could not run.`
}

// A finding's title in plain language, built here from its rule and value: the
// report itself carries only the policy's own wording, which the card still
// shows underneath.
const RULE_TITLES: Record<Exclude<Rule, 'never_send'>, string> = {
  approved_destinations: 'Gateway sent requests to a destination the policy does not list',
  allowed_deployment_types: 'AI deployment of a type the policy does not allow',
  max_log_retention_days: 'Event log kept longer than the policy allows',
}

// The three built-in categories (docs/formats.md section 2). A custom one is
// named by the company's own policy file, so it is shown as the policy names it.
const CATEGORY_NAMES: Record<string, string> = { iban: 'IBAN', card_number: 'Card number', email: 'Email address' }

export function findingTitle(finding: Finding): string {
  if (finding.rule !== 'never_send') return RULE_TITLES[finding.rule]
  // A never_send finding's value is its one category in brackets: "[iban]".
  const category = finding.value.replace(/^\[|\]$/g, '')
  return `Sensitive data sent to the AI: ${Object.hasOwn(CATEGORY_NAMES, category) ? CATEGORY_NAMES[category] : category}`
}

// How many findings of each severity, high first, leaving out the ones with none.
export function severitiesOf(report: AuditedReport): { priority: Priority; count: number }[] {
  return PRIORITIES.map((priority) => ({
    priority,
    count: report.findings.filter((finding) => finding.priority === priority).length,
  })).filter(({ count }) => count > 0)
}

// When the report was shown, by the browser's clock, to the minute, in UTC like
// the period above it.
export function runAtOf(time: Date): string {
  return `${time.toISOString().slice(0, 16).replace('T', ' ')} UTC`
}
