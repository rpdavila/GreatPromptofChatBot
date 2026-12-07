import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { readEvents } from '../../src/auditor/event-reader'
import { loadPolicy } from '../../src/auditor/policy-loader'
import { createStandInGateway } from '../../src/gateway/stand-in'
import type { Policy, Priority, Rule } from '../../src/shared/policy'
import type { Finding, Report } from '../../src/shared/report'

function sample(name: string): string {
  return readFileSync(new URL(`../../samples/${name}`, import.meta.url), 'utf8')
}

const RULES: Rule[] = ['approved_destinations', 'allowed_deployment_types', 'never_send', 'max_log_retention_days']
const PRIORITIES: Priority[] = ['high', 'medium', 'low']

// Checks an example file against the Report type field by field. The stand-in
// casts the same two files to Report; this is what holds that cast.
function readReport(name: string): Report {
  const value: unknown = JSON.parse(sample(name))
  expect(value).toBeTypeOf('object')
  const report = value as Report
  expect(report.schema_version).toBe(1)
  expect(report.company).toBeTypeOf('string')
  expect(report.period.from).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/)
  expect(report.period.to).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/)
  expect(Number.isInteger(report.events_examined)).toBe(true)
  expect(Number.isInteger(report.unreadable_events)).toBe(true)
  expect(Array.isArray(report.findings)).toBe(true)
  for (const finding of report.findings) {
    expect(RULES).toContain(finding.rule)
    expect(PRIORITIES).toContain(finding.priority)
    for (const text of [finding.value, finding.seen, finding.recommendation]) {
      expect(text).toBeTypeOf('string')
      expect(text).not.toBe('')
    }
  }
  expect(Array.isArray(report.checks_that_could_not_run)).toBe(true)
  for (const check of report.checks_that_could_not_run) {
    expect(RULES).toContain(check.rule)
    expect(check.reason).not.toBe('')
  }
  return report
}

function policy(name: string): Policy {
  const result = loadPolicy(sample(name))
  if (!result.ok) throw new Error(`${name} is not a valid policy: ${result.problems.join('; ')}`)
  return result.policy
}

// The policy value a finding must quote, rendered as the policy wrote it
// (src/shared/report.ts). never_send fails one category at a time, so its
// finding quotes that one category.
function expectedValue(finding: Finding, from: Policy): string {
  switch (finding.rule) {
    case 'approved_destinations':
      return `[${from.approved_destinations.join(', ')}]`
    case 'allowed_deployment_types':
      return `[${from.allowed_deployment_types.join(', ')}]`
    case 'never_send':
      return finding.value
    case 'max_log_retention_days':
      return String(from.max_log_retention_days)
  }
}

const STRICT = policy('policy.strict.yaml')
const RELAXED = policy('policy.relaxed.yaml')

describe('the example reports', () => {
  const cases: [string, Policy][] = [
    ['report.strict.example.json', STRICT],
    ['report.relaxed.example.json', RELAXED],
    ['report.could-not-run.example.json', STRICT],
  ]

  it.each(cases)('%s has the shape of a Report', (name) => {
    readReport(name)
  })

  it.each(cases)('%s quotes the company and the rules of its own policy', (name, from) => {
    const report = readReport(name)
    expect(report.company).toBe(from.company)
    for (const finding of report.findings) {
      expect(finding.priority).toBe(from.priority[finding.rule])
      expect(finding.value).toBe(expectedValue(finding, from))
      if (finding.rule === 'never_send') {
        expect(from.never_send.map((category) => `[${category}]`)).toContain(finding.value)
      }
    }
  })

  it.each(cases)('%s lists findings high before medium before low', (name) => {
    const order = readReport(name).findings.map((finding) => PRIORITIES.indexOf(finding.priority))
    expect(order).toStrictEqual([...order].sort((a, b) => a - b))
  })

  it.each(cases)('%s names each rule that could not run only once', (name) => {
    const named = readReport(name).checks_that_could_not_run.map((check) => check.rule)
    expect(new Set(named).size).toBe(named.length)
  })
})

describe('the example reports against the event logs they are taken from', () => {
  it('counts the events in events.example.jsonl', () => {
    const read = readEvents(sample('events.example.jsonl'))
    for (const name of ['report.strict.example.json', 'report.relaxed.example.json']) {
      const report = readReport(name)
      expect(report.events_examined).toBe(read.events.length)
      expect(report.unreadable_events).toBe(0)
    }
  })

  it('counts the readable and unreadable lines of events.invalid.example.jsonl', () => {
    const read = readEvents(sample('events.invalid.example.jsonl'))
    const report = readReport('report.could-not-run.example.json')
    expect(report.events_examined).toBe(read.events.length)
    expect(report.unreadable_events).toBe(Object.values(read.unreadable).reduce((sum, n) => sum + n, 0))
    expect(report.unreadable_events).toBeGreaterThan(0)
  })
})

describe('the two policies give different reports over the same events', () => {
  const strict = readReport('report.strict.example.json')
  const relaxed = readReport('report.relaxed.example.json')

  it('audits the same period and the same events', () => {
    expect(relaxed.period).toStrictEqual(strict.period)
    expect(relaxed.events_examined).toBe(strict.events_examined)
  })

  it('reports fewer findings under the relaxed policy', () => {
    expect(relaxed.findings.length).toBeLessThan(strict.findings.length)
  })

  it('reports the deployment type under the strict policy only', () => {
    const rules = (report: Report): Rule[] => report.findings.map((finding) => finding.rule)
    expect(rules(strict)).toContain('allowed_deployment_types')
    expect(rules(relaxed)).not.toContain('allowed_deployment_types')
  })
})

describe('the stand-in gateway', () => {
  const gateway = createStandInGateway()

  it('answers an audit with the example report for the policy asked for', async () => {
    const strict = await gateway.audit({ policy: 'strict', from: '2026-11-01T00:00:00Z', to: '2026-12-03T00:00:00Z' })
    const relaxed = await gateway.audit({ policy: 'relaxed', from: '2026-11-01T00:00:00Z', to: '2026-12-03T00:00:00Z' })
    expect(strict).toStrictEqual({ ok: true, report: readReport('report.strict.example.json') })
    expect(relaxed).toStrictEqual({ ok: true, report: readReport('report.relaxed.example.json') })
  })

  it('answers a chat message without sending it anywhere', async () => {
    const response = await gateway.chat({ message: 'Hello' })
    expect(response.ok).toBe(true)
    if (response.ok) expect(response.reply).not.toContain('Hello')
  })

  it('refuses an empty message with the error shape', async () => {
    const response = await gateway.chat({ message: '   ' })
    expect(response).toStrictEqual({ ok: false, code: 'bad_request', message: 'Type a message before sending it.' })
  })
})
