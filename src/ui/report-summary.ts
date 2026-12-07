import type { Report } from '../shared/report'

// The sentences the report screen puts above the findings. They are here and
// not in the screen because counting has rules - one request, two requests,
// none unreadable - and a rule with cases belongs where it can be tested.

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`
}

// The period the report says it covers, which is not necessarily the period
// that was asked for: the stand-in ignores the request and answers with a
// fixed one. The screen shows what the report audited, never what it sent.
export function periodOf(report: Report): string {
  return `${report.period.from.slice(0, 10)} to ${report.period.to.slice(0, 10)}`
}

export function examinedOf(report: Report): string {
  const requests = count(report.events_examined, 'request', 'requests')
  if (report.unreadable_events === 0) return `${requests} examined, every line readable`
  return `${requests} examined, ${count(report.unreadable_events, 'line', 'lines')} could not be read`
}

// "No deviation found" and not "compliant": docs/project-brief.md puts the
// legal judgement out of scope, so the screen reports what was seen and never
// gives the company a verdict on itself.
export function findingsOf(report: Report): string {
  if (report.findings.length === 0) return 'No deviation found'
  return `${count(report.findings.length, 'deviation', 'deviations')} found`
}
