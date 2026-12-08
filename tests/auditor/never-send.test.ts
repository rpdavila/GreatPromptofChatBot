import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { checkNeverSend } from '../../src/auditor/never-send'
import { loadPolicy } from '../../src/auditor/policy-loader'
import type { Event } from '../../src/shared/event'
import type { Policy } from '../../src/shared/policy'

function policy(changes: Partial<Policy> = {}): Policy {
  const text = readFileSync(new URL('../../samples/policy.strict.yaml', import.meta.url), 'utf8')
  const result = loadPolicy(text)
  if (!result.ok) throw new Error(result.problems.join('; '))
  return { ...result.policy, ...changes }
}

function event(user: string, categories: string[]): Event {
  return {
    schema_version: 1,
    request_id: `r-${user}-${categories.join('-')}`,
    time: '2026-11-03T09:14:52Z',
    user,
    destination: 'shop-ai.openai.azure.com',
    categories,
    counts: Object.fromEntries(categories.map((category) => [category, 1])),
  }
}

function staff(n: number): string[] {
  return Array.from({ length: n }, (_, i) => `staff-${String(i + 1).padStart(2, '0')}`)
}

describe('checkNeverSend', () => {
  it('runs with no findings when there are no events', () => {
    expect(checkNeverSend([], policy())).toStrictEqual({ rule: 'never_send', ran: true, findings: [] })
  })

  it('reports a built-in category by its readable name, with the policy priority', () => {
    const result = checkNeverSend([event('staff-07', ['iban']), event('staff-03', ['iban'])], policy())
    expect(result).toStrictEqual({
      rule: 'never_send',
      ran: true,
      findings: [
        {
          rule: 'never_send',
          value: '[iban]',
          priority: 'high',
          seen: '2 requests from 2 staff members (staff-03 and staff-07) contained an IBAN',
          recommendation: 'Tell staff not to send IBANs to the AI',
        },
      ],
    })
  })

  it('quotes a custom category by its policy name', () => {
    const result = checkNeverSend([event('staff-01', ['hr_term'])], policy())
    expect(result.ran && result.findings).toStrictEqual([
      {
        rule: 'never_send',
        value: '[hr_term]',
        priority: 'high',
        seen: '1 request from 1 staff member (staff-01) contained hr_term',
        recommendation: 'Tell staff not to send hr_term to the AI',
      },
    ])
  })

  it('takes the priority from the policy', () => {
    const relaxedPriority = { ...policy().priority, never_send: 'low' as const }
    const result = checkNeverSend([event('staff-01', ['email'])], policy({ priority: relaxedPriority }))
    expect(result.ran && result.findings.map((finding) => finding.priority)).toStrictEqual(['low'])
  })

  it('ignores a detected category that is not in never_send', () => {
    const result = checkNeverSend([event('staff-01', ['email'])], policy({ never_send: ['iban'] }))
    expect(result.ran && result.findings).toStrictEqual([])
  })

  it('lists findings in the order of the policy, not of the events', () => {
    const events = [event('staff-01', ['hr_term']), event('staff-02', ['email', 'iban'])]
    const result = checkNeverSend(events, policy())
    expect(result.ran && result.findings.map((finding) => finding.value)).toStrictEqual(['[iban]', '[email]', '[hr_term]'])
  })

  it('counts requests and distinct staff separately', () => {
    const events = [event('staff-02', ['email']), event('staff-02', ['email']), event('staff-01', ['email'])]
    const result = checkNeverSend(events, policy())
    expect(result.ran && result.findings[0].seen).toBe(
      '3 requests from 2 staff members (staff-01 and staff-02) contained an email address',
    )
  })

  it('lists five staff in full', () => {
    const result = checkNeverSend(staff(5).map((user) => event(user, ['card_number'])), policy())
    expect(result.ran && result.findings[0].seen).toBe(
      '5 requests from 5 staff members (staff-01, staff-02, staff-03, staff-04 and staff-05) contained a card number',
    )
  })

  it('names one other after five staff', () => {
    const result = checkNeverSend(staff(6).map((user) => event(user, ['iban'])), policy())
    expect(result.ran && result.findings[0].seen).toBe(
      '6 requests from 6 staff members (staff-01, staff-02, staff-03, staff-04, staff-05 and 1 other) contained an IBAN',
    )
  })

  it('counts the others after five staff', () => {
    const events = [...staff(7).reverse(), 'staff-01', 'staff-01'].map((user) => event(user, ['iban']))
    const result = checkNeverSend(events, policy())
    expect(result.ran && result.findings[0].seen).toBe(
      '9 requests from 7 staff members (staff-01, staff-02, staff-03, staff-04, staff-05 and 2 others) contained an IBAN',
    )
  })

  it('sorts staff IDs as plain text', () => {
    const events = ['staff-9', 'staff-10', 'staff-02'].map((user) => event(user, ['iban']))
    const result = checkNeverSend(events, policy())
    expect(result.ran && result.findings[0].seen).toBe(
      '3 requests from 3 staff members (staff-02, staff-10 and staff-9) contained an IBAN',
    )
  })

  it('does not mistake a custom category named like an object property for a built-in', () => {
    const result = checkNeverSend([event('staff-01', ['constructor'])], policy({ never_send: ['constructor'] }))
    expect(result.ran && result.findings[0].seen).toBe('1 request from 1 staff member (staff-01) contained constructor')
  })
})
