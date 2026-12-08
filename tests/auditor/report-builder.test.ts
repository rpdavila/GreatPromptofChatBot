import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parse, stringify } from 'yaml'
import { buildReport } from '../../src/auditor/report-builder'
import {
  EMPTY_ALLOWED_DEPLOYMENT_TYPES_WARNING,
  EMPTY_APPROVED_DESTINATIONS_WARNING,
  EMPTY_NEVER_SEND_WARNING,
  NO_EVENTS_WARNING,
} from '../../src/auditor/wording'
import type { AzureSettings } from '../../src/shared/azure-settings'
import type { Report } from '../../src/shared/report'

const STRICT_TEXT = readFileSync(new URL('../../samples/policy.strict.yaml', import.meta.url), 'utf8')

function policyWith(changes: Record<string, unknown>): string {
  return stringify({ ...parse(STRICT_TEXT), ...changes })
}

const PERIOD = { from: '2026-11-01T00:00:00Z', to: '2026-12-01T00:00:00Z' }

// Settings the strict policy accepts, so the Azure rules add no finding unless
// a test changes them.
const SETTINGS: AzureSettings = {
  deployment: { ok: true, fact: { label: 'regional', sku: 'Standard', location: 'germanywestcentral' } },
  retention: { ok: true, fact: { deleteAfterDays: 90 } },
}

function line(time: string, changes: Record<string, unknown> = {}): string {
  return JSON.stringify({
    schema_version: 1,
    request_id: `r-${time}`,
    time,
    user: 'staff-01',
    destination: 'shop-ai.openai.azure.com',
    categories: [],
    counts: {},
    ...changes,
  })
}

function log(...lines: string[]): string {
  return lines.join('\n')
}

type Audited = Extract<Report, { status: 'audited' }>

function audited(report: Report): Audited {
  if (report.status !== 'audited') throw new Error(`expected an audited report, got ${report.status}`)
  return report
}

function build(eventsText: string, policyText = STRICT_TEXT, period = PERIOD, settings = SETTINGS): Audited {
  return audited(buildReport(policyText, eventsText, period, settings))
}

describe('buildReport', () => {
  it('gives a policy_invalid report with every problem when the policy does not load', () => {
    const report = buildReport(policyWith({ schema_version: 2, company: 7 }), line('2026-11-02T00:00:00Z'), PERIOD, SETTINGS)
    expect(report).toStrictEqual({
      status: 'policy_invalid',
      schema_version: 1,
      policy_problems: ['schema_version: must be 1', 'company: must be text'],
    })
  })

  it('names the company and the period, and runs all four checks', () => {
    const report = build(line('2026-11-02T00:00:00Z'))
    expect(report.company).toBe('Musterhandel GmbH (fictional)')
    expect(report.period).toStrictEqual(PERIOD)
    expect(report.checks_run).toStrictEqual([
      'approved_destinations',
      'allowed_deployment_types',
      'never_send',
      'max_log_retention_days',
    ])
    expect(report.checks_that_could_not_run).toStrictEqual([])
    expect(report.findings).toStrictEqual([])
    expect(report.warnings).toStrictEqual([])
  })

  it('lists a setting part D could not read as could not run, with its reason, and still runs the rest', () => {
    const settings: AzureSettings = {
      deployment: { ok: false, reason: 'deployment reason' },
      retention: { ok: false, reason: 'retention reason' },
    }
    const report = build(line('2026-11-02T00:00:00Z'), STRICT_TEXT, PERIOD, settings)
    expect(report.checks_run).toStrictEqual(['approved_destinations', 'never_send'])
    expect(report.checks_that_could_not_run).toStrictEqual([
      { rule: 'allowed_deployment_types', reason: 'deployment reason' },
      { rule: 'max_log_retention_days', reason: 'retention reason' },
    ])
  })

  it('sorts the Azure findings in with the others, by priority then rule order', () => {
    const settings: AzureSettings = {
      deployment: { ok: true, fact: { label: 'global', sku: 'GlobalStandard', location: 'germanywestcentral' } },
      retention: { ok: true, fact: { deleteAfterDays: 180 } },
    }
    const report = build(line('2026-11-02T00:00:00Z', { destination: 'x.example' }), STRICT_TEXT, PERIOD, settings)
    expect(report.findings.map((finding) => [finding.priority, finding.rule])).toStrictEqual([
      ['high', 'approved_destinations'],
      ['high', 'allowed_deployment_types'],
      ['medium', 'max_log_retention_days'],
    ])
  })

  describe('the period', () => {
    it('includes an event exactly at from and excludes one exactly at to', () => {
      const report = build(log(line('2026-11-01T00:00:00Z'), line('2026-12-01T00:00:00Z')))
      expect(report.events_examined).toBe(1)
    })

    it('compares times as instants, so fractional seconds land on the right side of each edge', () => {
      const report = build(
        log(
          line('2026-10-31T23:59:59.9999Z'), // before from: out
          line('2026-11-01T00:00:00.5Z'), // after from: in
          line('2026-11-30T23:59:59.9999Z'), // before to: in
          line('2026-12-01T00:00:00.0001Z'), // after to: out
        ),
      )
      expect(report.events_examined).toBe(2)
    })

    it('runs the checks only on events within the period', () => {
      const report = build(
        log(
          line('2026-10-15T10:00:00Z', { destination: 'outside.example' }),
          line('2026-11-15T10:00:00Z', { destination: 'inside.example' }),
        ),
      )
      expect(report.findings.map((finding) => finding.seen)).toStrictEqual([
        '1 request from 1 staff member (staff-01) went to inside.example, which is not in approved_destinations',
      ])
    })

    it('counts unreadable lines across the whole log, not only the period', () => {
      const report = build(log(line('2026-11-02T00:00:00Z'), '{broken', line('2026-10-02T00:00:00Z', { schema_version: 2 })))
      expect(report.events_examined).toBe(1)
      expect(report.unreadable_events).toStrictEqual({
        broken_json: 1,
        unsupported_version: 1,
        missing_or_wrong_field: 0,
        unexpected_field: 0,
      })
    })
  })

  describe('warnings', () => {
    it('warns that an empty log is not a clean result', () => {
      expect(build('').warnings).toStrictEqual([NO_EVENTS_WARNING])
    })

    it('gives the same warning when every readable event falls outside the period', () => {
      expect(build(line('2026-10-02T00:00:00Z')).warnings).toStrictEqual([NO_EVENTS_WARNING])
    })

    it('warns differently when no event in the period is readable but some lines are not', () => {
      const events = Array.from({ length: 50 }, () => line('2026-10-02T00:00:00Z'))
      const report = build(log(...events, '{broken', '{broken', '{broken'))
      expect(report.warnings).toStrictEqual([
        'No readable events were found in this period. 3 lines in the event log could not be read, and some of them may fall in this period. This is not a clean result.',
      ])
    })

    it('says "1 line" and "it" for a single unreadable line', () => {
      expect(build('{broken').warnings).toStrictEqual([
        'No readable events were found in this period. 1 line in the event log could not be read, and it may fall in this period. This is not a clean result.',
      ])
    })

    it('gives no zero-events warning when there are readable events in the period, even with unreadable lines', () => {
      expect(build(log(line('2026-11-02T00:00:00Z'), '{broken')).warnings).toStrictEqual([])
    })

    it('states an empty never_send, which gives no findings', () => {
      const report = build(line('2026-11-02T00:00:00Z', { categories: ['iban'], counts: { iban: 1 } }), policyWith({ never_send: [] }))
      expect(report.warnings).toStrictEqual([EMPTY_NEVER_SEND_WARNING])
      expect(report.findings.filter((finding) => finding.rule === 'never_send')).toStrictEqual([])
    })

    it('states an empty approved_destinations, which makes every destination a finding', () => {
      const report = build(line('2026-11-02T00:00:00Z'), policyWith({ approved_destinations: [] }))
      expect(report.warnings).toStrictEqual([EMPTY_APPROVED_DESTINATIONS_WARNING])
      expect(report.findings.map((finding) => [finding.rule, finding.value])).toStrictEqual([['approved_destinations', '[]']])
    })

    it('states an empty allowed_deployment_types, which makes any deployment a finding', () => {
      const report = build(line('2026-11-02T00:00:00Z'), policyWith({ allowed_deployment_types: [] }))
      expect(report.warnings).toStrictEqual([EMPTY_ALLOWED_DEPLOYMENT_TYPES_WARNING])
      expect(report.findings.map((finding) => [finding.rule, finding.value])).toStrictEqual([['allowed_deployment_types', '[]']])
    })

    it('lists the warnings in their fixed order when several apply', () => {
      const report = build('', policyWith({ never_send: [], approved_destinations: [], allowed_deployment_types: [] }))
      expect(report.warnings).toStrictEqual([
        NO_EVENTS_WARNING,
        EMPTY_NEVER_SEND_WARNING,
        EMPTY_APPROVED_DESTINATIONS_WARNING,
        EMPTY_ALLOWED_DEPLOYMENT_TYPES_WARNING,
      ])
    })
  })

  describe('the order of the findings', () => {
    const events = log(
      line('2026-11-02T00:00:00Z', { destination: 'b.example', categories: ['email'], counts: { email: 1 } }),
      line('2026-11-03T00:00:00Z', { destination: 'a.example', categories: ['iban'], counts: { iban: 1 } }),
    )

    it('within one priority, follows the rule order, then each check\'s own order', () => {
      const report = build(events)
      expect(report.findings.map((finding) => finding.recommendation)).toStrictEqual([
        'Stop requests to a.example, or add it to approved_destinations if the company decides to',
        'Stop requests to b.example, or add it to approved_destinations if the company decides to',
        'Tell staff not to send IBANs to the AI',
        'Tell staff not to send email addresses to the AI',
      ])
    })

    it('puts a higher priority first, whatever the rule order', () => {
      const priority = { ...parse(STRICT_TEXT).priority, approved_destinations: 'low', never_send: 'medium' }
      const report = build(events, policyWith({ priority }))
      expect(report.findings.map((finding) => [finding.priority, finding.rule])).toStrictEqual([
        ['medium', 'never_send'],
        ['medium', 'never_send'],
        ['low', 'approved_destinations'],
        ['low', 'approved_destinations'],
      ])
    })
  })
})
