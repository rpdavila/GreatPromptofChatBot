import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { checkLogRetention } from '../../src/auditor/log-retention'
import { loadPolicy } from '../../src/auditor/policy-loader'
import type { RetentionFact, SettingRead } from '../../src/shared/azure-settings'
import type { Policy } from '../../src/shared/policy'

function policy(changes: Partial<Policy> = {}): Policy {
  const text = readFileSync(new URL('../../samples/policy.strict.yaml', import.meta.url), 'utf8')
  const result = loadPolicy(text)
  if (!result.ok) throw new Error(result.problems.join('; '))
  return { ...result.policy, ...changes }
}

function read(deleteAfterDays: number | null): SettingRead<RetentionFact> {
  return { ok: true, fact: { deleteAfterDays } }
}

describe('checkLogRetention', () => {
  it('runs with no findings below the max', () => {
    expect(checkLogRetention(read(30), policy())).toStrictEqual({ rule: 'max_log_retention_days', ran: true, findings: [] })
  })

  it('counts exactly the max as within it', () => {
    expect(checkLogRetention(read(90), policy())).toStrictEqual({ rule: 'max_log_retention_days', ran: true, findings: [] })
  })

  it('reports a setting above the max, quoting the max and its priority', () => {
    expect(checkLogRetention(read(180), policy())).toStrictEqual({
      rule: 'max_log_retention_days',
      ran: true,
      findings: [
        {
          rule: 'max_log_retention_days',
          value: '90',
          priority: 'medium',
          seen: 'The storage account is set to delete the event log after 180 days, more than max_log_retention_days',
          recommendation:
            'Set the storage account to delete the event log after 90 days or fewer, or raise max_log_retention_days if the company decides to',
        },
      ],
    })
  })

  it('reports no delete rule at all under every policy, even the longest max', () => {
    const result = checkLogRetention(read(null), policy({ max_log_retention_days: 3650 }))
    expect(result.ran && result.findings.map((finding) => [finding.value, finding.seen, finding.recommendation])).toStrictEqual([
      [
        '3650',
        'No enabled lifecycle rule is set to delete the event log, so nothing in the settings removes it',
        'Add a lifecycle rule that deletes the event log after 3650 days or fewer',
      ],
    ])
  })

  it('says "1 day" for one', () => {
    const result = checkLogRetention(read(2), policy({ max_log_retention_days: 1 }))
    expect(result.ran && result.findings.map((finding) => [finding.seen, finding.recommendation])).toStrictEqual([
      [
        'The storage account is set to delete the event log after 2 days, more than max_log_retention_days',
        'Set the storage account to delete the event log after 1 day or fewer, or raise max_log_retention_days if the company decides to',
      ],
    ])
  })

  it('accepts a max of 0 met by a rule at 0', () => {
    expect(checkLogRetention(read(0), policy({ max_log_retention_days: 0 }))).toStrictEqual({
      rule: 'max_log_retention_days',
      ran: true,
      findings: [],
    })
  })

  it('takes the priority from the policy', () => {
    const priority = { ...policy().priority, max_log_retention_days: 'low' as const }
    const result = checkLogRetention(read(180), policy({ priority }))
    expect(result.ran && result.findings.map((finding) => finding.priority)).toStrictEqual(['low'])
  })

  it("is could not run with part D's reason, unchanged, when the read failed", () => {
    const reason = "The storage account's management policy could not be read: the auditor identity has no Reader role on the storage account (403)"
    expect(checkLogRetention({ ok: false, reason }, policy())).toStrictEqual({
      rule: 'max_log_retention_days',
      ran: false,
      reason,
    })
  })
})
