import { describe, expect, it } from 'vitest'
import type { Report } from '../../src/shared/report'
import { examinedOf, findingsOf, periodOf } from '../../src/ui/report-summary'

const EMPTY: Report = {
  schema_version: 1,
  company: 'Musterhandel GmbH (fictional)',
  period: { from: '2026-11-01T00:00:00Z', to: '2026-12-03T00:00:00Z' },
  events_examined: 0,
  unreadable_events: 0,
  findings: [],
  checks_that_could_not_run: [],
}

function reportWith(changes: Partial<Report>): Report {
  return { ...EMPTY, ...changes }
}

function findings(n: number): Report['findings'] {
  return Array.from({ length: n }, () => ({
    rule: 'never_send' as const,
    value: '[iban]',
    priority: 'high' as const,
    seen: 'seen',
    recommendation: 'recommendation',
  }))
}

describe('the period a report says it covers', () => {
  it('shows the dates without the time, because the period is whole days', () => {
    expect(periodOf(EMPTY)).toBe('2026-11-01 to 2026-12-03')
  })

  it('shows the report period and not the one that was asked for', () => {
    // The stand-in ignores the request and answers with a fixed period, so a
    // screen that echoed its own input would claim an audit it did not get.
    const answered = reportWith({ period: { from: '2026-01-05T00:00:00Z', to: '2026-01-06T00:00:00Z' } })
    expect(periodOf(answered)).toBe('2026-01-05 to 2026-01-06')
  })
})

describe('what was examined', () => {
  it.each([
    [0, 0, '0 requests examined, every line readable'],
    [1, 0, '1 request examined, every line readable'],
    [7, 0, '7 requests examined, every line readable'],
    [1, 1, '1 request examined, 1 line could not be read'],
    [1, 2, '1 request examined, 2 lines could not be read'],
  ])('counts %i events and %i unreadable lines', (events, unreadable, expected) => {
    expect(examinedOf(reportWith({ events_examined: events, unreadable_events: unreadable }))).toBe(expected)
  })

  it('never hides a line it could not read', () => {
    const degraded = reportWith({ events_examined: 1, unreadable_events: 2 })
    expect(examinedOf(degraded)).toContain('could not be read')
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

  it.each([0, 1, 8])('never calls the company compliant or approved, at %i findings', (n) => {
    const said = findingsOf(reportWith({ findings: findings(n) })).toLowerCase()
    for (const forbidden of ['compliant', 'illegal', 'approved']) {
      expect(said).not.toContain(forbidden)
    }
  })
})
