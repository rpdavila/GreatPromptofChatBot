import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { buildReport } from '../../src/auditor/report-builder'
import { createAudit, type AuditDependencies } from '../../src/gateway/audit'
import { fixedSettings, OBSERVED_SETTINGS, UNREADABLE_SETTINGS } from '../../src/gateway/settings-source'
import type { AuditRequest, PolicyName } from '../../src/shared/api'

const sample = (name: string) => readFileSync(new URL(`../../samples/${name}`, import.meta.url), 'utf8')
const PERIOD = { from: '2026-11-01T00:00:00Z', to: '2026-12-03T00:00:00Z' }

function audit(overrides: Partial<AuditDependencies> = {}) {
  return createAudit({
    policies: {
      strict: () => Promise.resolve(sample('policy.strict.yaml')),
      relaxed: () => Promise.resolve(sample('policy.relaxed.yaml')),
    },
    events: { read: () => Promise.resolve(sample('events.example.jsonl')) },
    settings: fixedSettings(OBSERVED_SETTINGS),
    buildReport,
    ...overrides,
  })
}

describe('the audit endpoint of part B', () => {
  // Fake store and fake settings, real report builder: with the observed
  // settings the gateway gives exactly the example reports.
  it.each<[PolicyName, string]>([
    ['strict', 'report.strict.example.json'],
    ['relaxed', 'report.relaxed.example.json'],
  ])('gives the %s example report over the example events and the observed settings', async (policy, file) => {
    expect(await audit()({ policy, ...PERIOD })).toStrictEqual({ ok: true, report: JSON.parse(sample(file)) })
  })

  it('reports on the period asked for, not a fixed one', async () => {
    const response = await audit()({ policy: 'strict', from: '2026-11-05T00:00:00Z', to: '2026-12-03T00:00:00Z' })
    expect(response.ok && response.report.status === 'audited' && response.report.period).toStrictEqual({
      from: '2026-11-05T00:00:00Z',
      to: '2026-12-03T00:00:00Z',
    })
  })

  it('lists both Azure checks as could not run with the unreadable settings', async () => {
    const response = await audit({ settings: fixedSettings(UNREADABLE_SETTINGS) })({ policy: 'strict', ...PERIOD })
    expect(response.ok && response.report.status === 'audited' && response.report.checks_that_could_not_run.map((c) => c.rule)).toStrictEqual([
      'allowed_deployment_types',
      'max_log_retention_days',
    ])
  })

  it.each(['nope', '__proto__', 'toString'])('refuses the policy name %s as a bad request', async (policy) => {
    const response = await audit()({ policy: policy as PolicyName, ...PERIOD })
    expect(response).toStrictEqual({ ok: false, code: 'bad_request', message: `There is no policy called ${policy}.` })
  })

  const NOT_UTC = 'The period needs a start and an end in UTC, such as 2026-11-01T00:00:00Z.'
  const BACKWARDS = 'The start of the period must be before its end.'
  it.each<[string, Omit<AuditRequest, 'policy'>, string]>([
    ['a start without Z', { from: '2026-11-01T00:00:00', to: PERIOD.to }, NOT_UTC],
    ['an end that is only a date', { from: PERIOD.from, to: '2026-12-03' }, NOT_UTC],
    ['a day the month does not have', { from: '2026-02-30T00:00:00Z', to: PERIOD.to }, NOT_UTC],
    ['an offset instead of Z', { from: '2026-11-01T00:00:00+01:00', to: PERIOD.to }, NOT_UTC],
    ['the start after the end', { from: PERIOD.to, to: PERIOD.from }, BACKWARDS],
    ['the start equal to the end', { from: PERIOD.from, to: PERIOD.from }, BACKWARDS],
  ])('refuses %s as a bad request', async (_, period, message) => {
    expect(await audit()({ policy: 'strict', ...period })).toStrictEqual({ ok: false, code: 'bad_request', message })
  })

  it('reads nothing when it refuses the request', async () => {
    const read = vi.fn(() => Promise.resolve(''))
    await audit({ events: { read } })({ policy: 'strict', from: PERIOD.to, to: PERIOD.from })
    expect(read).not.toHaveBeenCalled()
  })

  it('answers upstream_unavailable when the event log cannot be read, without repeating the error', async () => {
    const events = { read: () => Promise.reject(new Error('ENOENT: /secret/path/events.jsonl')) }
    expect(await audit({ events })({ policy: 'strict', ...PERIOD })).toStrictEqual({
      ok: false,
      code: 'upstream_unavailable',
      message: 'The event log could not be read. Try again, and tell the team if it keeps happening.',
    })
  })
})
