import { describe, expect, it } from 'vitest'
import type { UnreadableCounts } from '../../src/shared/report'
import { askedPeriodOf, examinedOf, findingsOf, findingTitle, periodOf, severitiesOf } from '../../src/ui/report-summary'
import type { AuditedReport } from '../../src/ui/report-summary'

const NONE_UNREADABLE: UnreadableCounts = { broken_json: 0, unsupported_version: 0, missing_or_wrong_field: 0, unexpected_field: 0 }

const EMPTY: AuditedReport = {
  status: 'audited',
  schema_version: 1,
  company: 'Musterhandel GmbH (fictional)',
  warnings: [],
  period: { from: '2026-11-01T00:00:00Z', to: '2026-12-03T00:00:00Z' },
  events_examined: 0,
  unreadable_events: NONE_UNREADABLE,
  checks_run: [],
  findings: [],
  checks_that_could_not_run: [],
}

function reportWith(changes: Partial<AuditedReport>): AuditedReport {
  return { ...EMPTY, ...changes }
}

function findings(n: number): AuditedReport['findings'] {
  return Array.from({ length: n }, () => ({
    rule: 'never_send' as const,
    value: '[iban]',
    priority: 'high' as const,
    seen: 'seen',
    recommendation: 'recommendation',
  }))
}

describe('the period a report says it covers', () => {
  it('shows the last day audited, because the end of a period is not included', () => {
    expect(periodOf(EMPTY)).toBe('2026-11-01 to 2026-12-02')
  })

  it('shows a one-day period as that day alone', () => {
    expect(periodOf(reportWith({ period: { from: '2026-12-01T00:00:00Z', to: '2026-12-02T00:00:00Z' } }))).toBe('2026-12-01')
  })

  it('crosses a month and a year back to the last day audited', () => {
    expect(periodOf(reportWith({ period: { from: '2026-12-01T00:00:00Z', to: '2027-01-01T00:00:00Z' } }))).toBe(
      '2026-12-01 to 2026-12-31',
    )
    expect(periodOf(reportWith({ period: { from: '2028-02-01T00:00:00Z', to: '2028-03-01T00:00:00.000Z' } }))).toBe(
      '2028-02-01 to 2028-02-29',
    )
  })

  it('shows the end day itself when the period ends later in that day, since part of it was audited', () => {
    // No gateway sends such an end today; the rule that handles midnight
    // handles it with no case of its own.
    expect(periodOf(reportWith({ period: { from: '2026-11-01T00:00:00Z', to: '2026-12-03T12:00:00Z' } }))).toBe(
      '2026-11-01 to 2026-12-03',
    )
  })

  it('shows the report period and not the one that was asked for', () => {
    // A gateway may answer for another period, as the stand-in does, so a
    // screen that echoed its own input would claim an audit it did not get.
    const answered = reportWith({ period: { from: '2026-01-05T00:00:00Z', to: '2026-01-06T00:00:00Z' } })
    expect(periodOf(answered)).toBe('2026-01-05')
  })
})

describe('the period asked for, next to the one answered', () => {
  it('says nothing when they are the same', () => {
    expect(askedPeriodOf(EMPTY, EMPTY.period)).toBeNull()
  })

  it('names both when they differ', () => {
    const asked = { from: '2026-11-05T00:00:00Z', to: '2026-11-20T00:00:00Z' }
    expect(askedPeriodOf(EMPTY, asked)).toBe('You asked for 2026-11-05 to 2026-11-19. This report covers 2026-11-01 to 2026-12-02.')
  })
})

describe('what was examined', () => {
  it.each([
    [0, 0, '0 requests examined, every line readable'],
    [1, 0, '1 request examined, every line readable'],
    [7, 0, '7 requests examined, every line readable'],
    [1, 1, '1 request examined, 1 line in the event log could not be read'],
    [1, 2, '1 request examined, 2 lines in the event log could not be read'],
  ])('counts %i events and %i unreadable lines', (events, unreadable, expected) => {
    const counts = { ...NONE_UNREADABLE, broken_json: unreadable }
    expect(examinedOf(reportWith({ events_examined: events, unreadable_events: counts }))).toBe(expected)
  })

  it('adds the unreadable lines up across every reason', () => {
    const counts: UnreadableCounts = { broken_json: 1, unsupported_version: 2, missing_or_wrong_field: 3, unexpected_field: 4 }
    expect(examinedOf(reportWith({ events_examined: 1, unreadable_events: counts }))).toBe(
      '1 request examined, 10 lines in the event log could not be read',
    )
  })
})

describe('how many deviations', () => {
  it.each([
    [0, 'No deviation found'],
    [1, '1 deviation found'],
    [8, '8 deviations found'],
  ])('says it for %i findings', (n, expected) => {
    expect(findingsOf(reportWith({ findings: findings(n) }))).toBe(expected)
  })

  it.each([
    [0, 1, 'No deviation found in the checks that ran. 1 check could not run.'],
    [0, 2, 'No deviation found in the checks that ran. 2 checks could not run.'],
    [3, 1, '3 deviations found in the checks that ran. 1 check could not run.'],
  ])('says, at %i findings, that %i checks could not run', (n, notRun, expected) => {
    const checks = Array.from({ length: notRun }, () => ({ rule: 'max_log_retention_days' as const, reason: 'reason' }))
    expect(findingsOf(reportWith({ findings: findings(n), checks_that_could_not_run: checks }))).toBe(expected)
  })

  it.each([0, 1, 8])('never calls the company compliant or approved, at %i findings', (n) => {
    const said = findingsOf(reportWith({ findings: findings(n) })).toLowerCase()
    for (const forbidden of ['compliant', 'illegal', 'approved']) {
      expect(said).not.toContain(forbidden)
    }
  })
})

describe('a finding card title, in plain language', () => {
  const finding = (rule: AuditedReport['findings'][number]['rule'], value: string) =>
    ({ rule, value, priority: 'high', seen: 'seen', recommendation: 'do' }) as const

  it.each([
    ['approved_destinations', '[shop-ai.openai.azure.com]', 'Gateway sent requests to a destination the policy does not list'],
    ['allowed_deployment_types', '[data_zone_eu, regional]', 'AI deployment of a type the policy does not allow'],
    ['max_log_retention_days', '90', 'Event log kept longer than the policy allows'],
    ['never_send', '[iban]', 'Sensitive data sent to the AI: IBAN'],
    ['never_send', '[card_number]', 'Sensitive data sent to the AI: Card number'],
    ['never_send', '[email]', 'Sensitive data sent to the AI: Email address'],
  ] as const)('titles %s %s as "%s"', (rule, value, title) => {
    expect(findingTitle(finding(rule, value))).toBe(title)
  })

  // A custom category is the company's own name, from its own policy file.
  it('names a custom category as the policy does', () => {
    expect(findingTitle(finding('never_send', '[customer_no]'))).toBe('Sensitive data sent to the AI: customer_no')
    expect(findingTitle(finding('never_send', '[toString]'))).toBe('Sensitive data sent to the AI: toString')
  })
})

describe('the deviations by severity', () => {
  it('counts each severity, high first, and leaves out the ones with none', () => {
    const report = reportWith({
      findings: [
        { ...findings(1)[0], priority: 'medium' },
        ...findings(2),
        { ...findings(1)[0], priority: 'medium' },
      ],
    })
    expect(severitiesOf(report)).toStrictEqual([
      { priority: 'high', count: 2 },
      { priority: 'medium', count: 2 },
    ])
  })

  it('is empty when nothing was found', () => {
    expect(severitiesOf(EMPTY)).toStrictEqual([])
  })
})
