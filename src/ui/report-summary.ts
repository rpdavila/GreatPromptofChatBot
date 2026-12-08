import type { Report } from '../shared/report'

// The report the auditor could build. The other kind, policy_invalid, has no
// period, counts or findings to summarise: the screen lists its problems.
export type AuditedReport = Extract<Report, { status: 'audited' }>

// The sentences the report screen puts above the findings. They are here and
// not in the screen because counting has rules - one request, two requests,
// none unreadable - and a rule with cases belongs where it can be tested.

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`
}

// The period the report says it covers, which is not necessarily the period
// that was asked for: the stand-in ignores the request and answers with a
// fixed one. The screen shows what the report audited, never what it sent.
export function periodOf(report: AuditedReport): string {
  return `${report.period.from.slice(0, 10)} to ${report.period.to.slice(0, 10)}`
}

// Said only when the two differ, so a report over another period is not read
// as the answer to the dates on the form.
export function askedPeriodOf(report: AuditedReport, asked: AuditedReport['period']): string | null {
  if (report.period.from === asked.from && report.period.to === asked.to) return null
  return `You asked for ${asked.from.slice(0, 10)} to ${asked.to.slice(0, 10)}. This report covers ${periodOf(report)}.`
}

// The reader counts unreadable lines per reason; the headline needs only the
// total, and a total above zero is never hidden.
export function examinedOf(report: AuditedReport): string {
  const requests = count(report.events_examined, 'request', 'requests')
  const unreadable = Object.values(report.unreadable_events).reduce((sum, n) => sum + n, 0)
  if (unreadable === 0) return `${requests} examined, every line readable`
  return `${requests} examined, ${count(unreadable, 'line', 'lines')} in the event log could not be read`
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
