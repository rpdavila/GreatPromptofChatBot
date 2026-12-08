import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { checkApprovedDestinations } from '../../src/auditor/approved-destinations'
import { readEvents } from '../../src/auditor/event-reader'
import { checkNeverSend } from '../../src/auditor/never-send'
import { loadPolicy } from '../../src/auditor/policy-loader'
import { buildReport } from '../../src/auditor/report-builder'
import { createStandInGateway } from '../../src/gateway/stand-in'
import { readAzureSettings } from '../../src/settings/azure-settings'
import type { ArmGet, AzureSettingsTarget } from '../../src/settings/azure-settings'
import type { PolicyName } from '../../src/shared/api'
import type { AzureSettings } from '../../src/shared/azure-settings'
import { PRIORITIES, RULES } from '../../src/shared/policy'
import type { DeploymentType, Policy, Rule } from '../../src/shared/policy'
import type { Report } from '../../src/shared/report'

function sample(name: string): string {
  return readFileSync(new URL(`../../samples/${name}`, import.meta.url), 'utf8')
}

type AuditedReport = Extract<Report, { status: 'audited' }>

// Checks an example file against the Report type field by field. The stand-in
// casts the same three files to Report; this is what holds that cast. All three
// are audited reports.
function readReport(name: string): AuditedReport {
  const value: unknown = JSON.parse(sample(name))
  expect(value).toBeTypeOf('object')
  expect(value).not.toBeNull()
  const report = value as AuditedReport
  expect(report.status).toBe('audited')
  expect(report.schema_version).toBe(1)
  expect(report.company).toBeTypeOf('string')
  expect(Array.isArray(report.warnings)).toBe(true)
  for (const warning of report.warnings) {
    expect(warning).toBeTypeOf('string')
    expect(warning).not.toBe('')
  }
  expect(report.period.from).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/)
  expect(report.period.to).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/)
  expect(Number.isInteger(report.events_examined)).toBe(true)
  expect(Object.keys(report.unreadable_events).sort()).toStrictEqual(
    ['broken_json', 'missing_or_wrong_field', 'unexpected_field', 'unsupported_version'],
  )
  for (const n of Object.values(report.unreadable_events)) expect(Number.isInteger(n)).toBe(true)
  expect(Array.isArray(report.checks_run)).toBe(true)
  for (const rule of report.checks_run) expect(RULES).toContain(rule)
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
// (src/shared/report.ts). never_send is not here: it fails one category at a
// time, so its findings quote one entry of the list rather than the whole
// value, and the caller checks that instead.
function wholeValue(rule: Exclude<Rule, 'never_send'>, from: Policy): string {
  switch (rule) {
    case 'approved_destinations':
      return `[${from.approved_destinations.join(', ')}]`
    case 'allowed_deployment_types':
      return `[${from.allowed_deployment_types.join(', ')}]`
    case 'max_log_retention_days':
      return String(from.max_log_retention_days)
  }
}

const STRICT = policy('policy.strict.yaml')
const RELAXED = policy('policy.relaxed.yaml')

// The two Azure settings both example reports are taken from, fixed by
// docs/adr/ADR-0004-azure-demo-decisions.md: one GlobalStandard deployment,
// and event log blobs deleted after 180 days.
const OBSERVED_DEPLOYMENT_TYPE: DeploymentType = 'global'
const OBSERVED_RETENTION_DAYS = 180

describe('the example reports', () => {
  // A Report names no policy, so the third file is paired with the strict one
  // by choice: it has no findings, and both sample policies carry the same
  // company, so only its shape and its counts are really checked.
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
      if (finding.rule === 'never_send') {
        expect(from.never_send.map((category) => `[${category}]`)).toContain(finding.value)
      } else {
        expect(finding.value).toBe(wholeValue(finding.rule, from))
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

  // checks_run lists every check that ran, so between them the two lists name
  // each rule exactly once, and a finding only comes from a check that ran.
  it.each(cases)('%s names every rule once, as run or as could not run', (name) => {
    const report = readReport(name)
    const named = [...report.checks_run, ...report.checks_that_could_not_run.map((check) => check.rule)]
    expect([...named].sort()).toStrictEqual([...RULES].sort())
    for (const finding of report.findings) expect(report.checks_run).toContain(finding.rule)
  })
})

describe('the example reports against the event logs they are taken from', () => {
  it('counts the events in events.example.jsonl', () => {
    const read = readEvents(sample('events.example.jsonl'))
    for (const name of ['report.strict.example.json', 'report.relaxed.example.json']) {
      const report = readReport(name)
      expect(report.events_examined).toBe(read.events.length)
      expect(report.unreadable_events).toStrictEqual(read.unreadable)
    }
  })

  // The findings of the two checks that need only events and a policy are what
  // the real checks produce, sentence for sentence, so the example files cannot
  // drift from the code.
  it.each([
    ['report.strict.example.json', STRICT],
    ['report.relaxed.example.json', RELAXED],
  ] as const)('%s holds exactly the never_send and approved_destinations findings the checks give', (name, from) => {
    const { events } = readEvents(sample('events.example.jsonl'))
    const report = readReport(name)
    for (const result of [checkApprovedDestinations(events, from), checkNeverSend(events, from)]) {
      expect(result.ran && result.findings).toStrictEqual(
        report.findings.filter((finding) => finding.rule === result.rule),
      )
    }
  })

  // The report builder reproduces each example report exactly, from the
  // sample files and the Azure settings ADR-0004 fixes: one GlobalStandard
  // deployment and event log blobs deleted after 180 days.
  const OBSERVED_SETTINGS: AzureSettings = {
    deployment: { ok: true, fact: { label: OBSERVED_DEPLOYMENT_TYPE, sku: 'GlobalStandard', location: 'germanywestcentral' } },
    retention: { ok: true, fact: { deleteAfterDays: OBSERVED_RETENTION_DAYS } },
  }

  it.each([
    ['report.strict.example.json', 'policy.strict.yaml'],
    ['report.relaxed.example.json', 'policy.relaxed.yaml'],
  ])('%s is exactly what the report builder gives', (name, policyFile) => {
    const example = readReport(name)
    const built = buildReport(sample(policyFile), sample('events.example.jsonl'), example.period, OBSERVED_SETTINGS)
    expect(built).toStrictEqual(example)
  })

  // The day the role assignment was wrong. The reasons come from part D itself,
  // answered 403 on every read, rather than retyped here, so rewording them in
  // src/settings/azure-settings.ts fails this test until the example follows.
  it('report.could-not-run.example.json is exactly what the report builder gives when Azure answers 403', async () => {
    const example = readReport('report.could-not-run.example.json')
    const forbidden: ArmGet = () => Promise.resolve(new Response(null, { status: 403 }))
    const target: AzureSettingsTarget = {
      auditorClientId: 'auditor',
      subscriptionId: 'sub',
      resourceGroup: 'rg',
      openAiAccount: 'shop-ai',
      deployment: 'chat',
      storageAccount: 'shoplogs',
      eventLogPrefix: 'events/',
      eventBlobType: 'appendBlob',
    }
    const settings = await readAzureSettings(target, forbidden)
    const built = buildReport(sample('policy.strict.yaml'), sample('events.invalid.example.jsonl'), example.period, settings)
    expect(built).toStrictEqual(example)
  })

  it('counts the readable and unreadable lines of events.invalid.example.jsonl', () => {
    const read = readEvents(sample('events.invalid.example.jsonl'))
    const report = readReport('report.could-not-run.example.json')
    expect(report.events_examined).toBe(read.events.length)
    expect(report.unreadable_events).toStrictEqual(read.unreadable)
    expect(Object.values(report.unreadable_events).some((n) => n > 0)).toBe(true)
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

  // The two rules the Azure settings decide, tied to the policy rather than
  // restated from the files: a one-value policy edit, which is the only move
  // the demo makes, has to fail here instead of quietly leaving an example
  // report that says the opposite of what its policy now asks.
  const reports = (): [string, AuditedReport][] => [
    ['strict', strict],
    ['relaxed', relaxed],
  ]
  const policies: Record<string, Policy> = { strict: STRICT, relaxed: RELAXED }
  const reported = (report: AuditedReport, rule: Rule): boolean =>
    report.findings.some((finding) => finding.rule === rule)

  it.each(reports())('reports the %s deployment type exactly when the policy forbids it', (name, report) => {
    expect(reported(report, 'allowed_deployment_types')).toBe(
      !policies[name].allowed_deployment_types.includes(OBSERVED_DEPLOYMENT_TYPE),
    )
  })

  it.each(reports())('reports the %s retention exactly when the policy allows less than is kept', (name, report) => {
    expect(reported(report, 'max_log_retention_days')).toBe(
      policies[name].max_log_retention_days < OBSERVED_RETENTION_DAYS,
    )
  })

  it.each(reports())('takes %s from the same Azure settings', (_name, report) => {
    for (const finding of report.findings) {
      if (finding.rule === 'allowed_deployment_types') expect(finding.seen).toContain('GlobalStandard')
      if (finding.rule === 'max_log_retention_days') expect(finding.seen).toContain(`${OBSERVED_RETENTION_DAYS} days`)
    }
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

  it('answers with the could-not-run example when asked for exactly its period, under either policy', async () => {
    const period = { from: '2026-12-01T00:00:00Z', to: '2026-12-02T00:00:00Z' }
    const expected = { ok: true, report: readReport('report.could-not-run.example.json') }
    expect(await gateway.audit({ policy: 'strict', ...period })).toStrictEqual(expected)
    expect(await gateway.audit({ policy: 'relaxed', ...period })).toStrictEqual(expected)
  })

  it('answers a chat message without sending it anywhere', async () => {
    const response = await gateway.chat({ message: 'Hello' })
    expect(response.ok).toBe(true)
    if (response.ok) expect(response.reply).not.toContain('Hello')
  })

  it('refuses a policy name it was not given, however the name is spelled', async () => {
    const period = { from: '2026-11-01T00:00:00Z', to: '2026-12-03T00:00:00Z' }
    // Cast: part B will serve this across a wire, where the name is whatever
    // the caller sent. __proto__ is the spelling that answers an object.
    for (const policy of ['nope', '__proto__', 'constructor'] as unknown as PolicyName[]) {
      expect(await gateway.audit({ policy, ...period })).toStrictEqual({
        ok: false,
        code: 'bad_request',
        message: `There is no policy called ${policy}.`,
      })
    }
  })

  it('refuses an empty message with the error shape', async () => {
    const response = await gateway.chat({ message: '   ' })
    expect(response).toStrictEqual({ ok: false, code: 'bad_request', message: 'Type a message before sending it.' })
  })
})
