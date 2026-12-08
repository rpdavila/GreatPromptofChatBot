import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { checkApprovedDestinations } from '../../src/auditor/approved-destinations'
import { loadPolicy } from '../../src/auditor/policy-loader'
import type { Event } from '../../src/shared/event'
import type { Policy } from '../../src/shared/policy'

function policy(changes: Partial<Policy> = {}): Policy {
  const text = readFileSync(new URL('../../samples/policy.strict.yaml', import.meta.url), 'utf8')
  const result = loadPolicy(text)
  if (!result.ok) throw new Error(result.problems.join('; '))
  return { ...result.policy, ...changes }
}

function event(user: string, destination: string): Event {
  return {
    schema_version: 1,
    request_id: `r-${user}-${destination}`,
    time: '2026-11-03T09:14:52Z',
    user,
    destination,
    categories: [],
    counts: {},
  }
}

describe('checkApprovedDestinations', () => {
  it('runs with no findings when there are no events', () => {
    expect(checkApprovedDestinations([], policy())).toStrictEqual({
      rule: 'approved_destinations',
      ran: true,
      findings: [],
    })
  })

  it('runs with no findings when every request went to an approved host', () => {
    const result = checkApprovedDestinations([event('staff-01', 'shop-ai.openai.azure.com')], policy())
    expect(result.ran && result.findings).toStrictEqual([])
  })

  it('reports an unapproved host, quoting the whole policy value and its priority', () => {
    const result = checkApprovedDestinations([event('staff-05', 'translate-free.example')], policy())
    expect(result).toStrictEqual({
      rule: 'approved_destinations',
      ran: true,
      findings: [
        {
          rule: 'approved_destinations',
          value: '[shop-ai.openai.azure.com]',
          priority: 'high',
          seen: '1 request from 1 staff member (staff-05) went to translate-free.example, which is not in approved_destinations',
          recommendation:
            'Stop requests to translate-free.example, or add it to approved_destinations if the company decides to',
        },
      ],
    })
  })

  it('takes the priority from the policy', () => {
    const priority = { ...policy().priority, approved_destinations: 'medium' as const }
    const result = checkApprovedDestinations([event('staff-05', 'a.example')], policy({ priority }))
    expect(result.ran && result.findings.map((finding) => finding.priority)).toStrictEqual(['medium'])
  })

  it('gives one finding per host, sorted by host', () => {
    const events = [event('staff-01', 'b.example'), event('staff-02', 'a.example'), event('staff-03', 'b.example')]
    const result = checkApprovedDestinations(events, policy())
    expect(result.ran && result.findings.map((finding) => finding.seen)).toStrictEqual([
      '1 request from 1 staff member (staff-02) went to a.example, which is not in approved_destinations',
      '2 requests from 2 staff members (staff-01 and staff-03) went to b.example, which is not in approved_destinations',
    ])
  })

  it('compares hosts ignoring case on both sides', () => {
    const events = [event('staff-01', 'SHOP-AI.openai.azure.com'), event('staff-02', 'other-ai.example')]
    const result = checkApprovedDestinations(events, policy({ approved_destinations: ['Other-AI.example', 'shop-ai.openai.azure.com'] }))
    expect(result.ran && result.findings).toStrictEqual([])
  })

  it('groups spellings of one host into one finding, shown in lower case', () => {
    const events = [event('staff-01', 'Translate-Free.example'), event('staff-02', 'translate-free.example')]
    const result = checkApprovedDestinations(events, policy())
    expect(result.ran && result.findings.map((finding) => [finding.seen, finding.recommendation])).toStrictEqual([
      [
        '2 requests from 2 staff members (staff-01 and staff-02) went to translate-free.example, which is not in approved_destinations',
        'Stop requests to translate-free.example, or add it to approved_destinations if the company decides to',
      ],
    ])
  })

  it('quotes the policy value as the company wrote it', () => {
    const approved = ['Shop-AI.openai.azure.com', 'second.example']
    const result = checkApprovedDestinations([event('staff-01', 'x.example')], policy({ approved_destinations: approved }))
    expect(result.ran && result.findings[0].value).toBe('[Shop-AI.openai.azure.com, second.example]')
  })
})
