import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parse, stringify } from 'yaml'
import { loadPolicy } from '../../src/auditor/policy-loader'

function sample(name: string): string {
  return readFileSync(new URL(`../../samples/${name}`, import.meta.url), 'utf8')
}

const STRICT_TEXT = sample('policy.strict.yaml')

// The strict sample with some fields replaced; undefined removes a field.
function strictWith(changes: Record<string, unknown>): string {
  const policy = { ...parse(STRICT_TEXT), ...changes }
  for (const [key, value] of Object.entries(changes)) if (value === undefined) delete policy[key]
  return stringify(policy)
}

function problemsOf(text: string): string[] {
  const result = loadPolicy(text)
  return result.ok ? [] : result.problems
}

describe('loadPolicy', () => {
  it('loads the strict sample field for field', () => {
    expect(loadPolicy(STRICT_TEXT)).toEqual({
      ok: true,
      policy: {
        schema_version: 1,
        company: 'Musterhandel GmbH (fictional)',
        approved_destinations: ['shop-ai.openai.azure.com'],
        allowed_deployment_types: ['data_zone_eu', 'regional'],
        never_send: ['iban', 'card_number', 'email', 'customer_no', 'hr_term'],
        max_log_retention_days: 90,
        custom_detectors: {
          customer_no: { pattern: 'KD-\\d{6}' },
          hr_term: { keywords: ['salary', 'dismissal', 'warning letter'] },
        },
        priority: {
          approved_destinations: 'high',
          allowed_deployment_types: 'high',
          never_send: 'high',
          max_log_retention_days: 'medium',
        },
      },
    })
  })

  it('loads the relaxed sample with its own values', () => {
    const result = loadPolicy(sample('policy.relaxed.yaml'))
    if (!result.ok) throw new Error(result.problems.join('\n'))
    expect(result.policy.never_send).toEqual(['iban', 'card_number'])
    expect(result.policy.allowed_deployment_types).toEqual(['data_zone_eu', 'regional', 'global'])
    expect(result.policy.max_log_retention_days).toBe(365)
    expect(result.policy.priority.max_log_retention_days).toBe('low')
  })

  it('loads a policy without custom_detectors, and with empty lists', () => {
    const result = loadPolicy(strictWith({ custom_detectors: undefined, never_send: [], approved_destinations: [] }))
    expect(result.ok).toBe(true)
  })

  const oneProblem: [string, string, string][] = [
    ['an unknown never_send category', strictWith({ never_send: ['ibna'] }),
      'never_send: "ibna" is not iban, card_number, email, customer_no, hr_term'],
    ['an unknown deployment type', strictWith({ allowed_deployment_types: ['data_zone_EU'] }),
      'allowed_deployment_types: "data_zone_EU" is not global, data_zone_eu, regional'],
    ['a misspelt priority rule',
      strictWith({ priority: { approved_destinations: 'high', allowed_deployment_types: 'high', never_send: 'high', max_log_retention_days: 'low', never_sned: 'high' } }),
      'priority: "never_sned" is not approved_destinations, allowed_deployment_types, never_send, max_log_retention_days'],
    ['a rule with no priority',
      strictWith({ priority: { approved_destinations: 'high', allowed_deployment_types: 'high', never_send: 'high' } }),
      'priority: no priority for max_log_retention_days'],
    ['a priority that is not high, medium or low',
      strictWith({ priority: { approved_destinations: 'urgent', allowed_deployment_types: 'high', never_send: 'high', max_log_retention_days: 'low' } }),
      'priority.approved_destinations: must be high, medium or low'],
    ['a missing required field', strictWith({ max_log_retention_days: undefined }), 'max_log_retention_days: missing'],
    ['a retention that is not a whole number', strictWith({ max_log_retention_days: 'ninety' }),
      'max_log_retention_days: must be a whole number of days, 0 or more'],
    ['an unknown top-level field', strictWith({ retention_days: 30 }), 'retention_days: not a policy field'],
    ['an unsupported schema_version', strictWith({ schema_version: 2 }), 'schema_version: must be 1'],
    ['a custom detector named like a built-in',
      strictWith({ custom_detectors: { iban: { pattern: 'DE\\d+' } }, never_send: ['iban'] }),
      'custom_detectors.iban: "iban" is a built-in detector'],
    ['a detector with both pattern and keywords',
      strictWith({ custom_detectors: { customer_no: { pattern: 'KD-\\d{6}', keywords: ['KD'] }, hr_term: { keywords: ['salary'] } } }),
      'custom_detectors.customer_no: must have exactly one of pattern or keywords'],
    ['a pattern that does not compile',
      strictWith({ custom_detectors: { customer_no: { pattern: 'KD-(' }, hr_term: { keywords: ['salary'] } } }),
      'custom_detectors.customer_no.pattern: not a valid regular expression'],
    ['a pattern longer than 200 characters',
      strictWith({ custom_detectors: { customer_no: { pattern: 'K'.repeat(201) }, hr_term: { keywords: ['salary'] } } }),
      'custom_detectors.customer_no.pattern: longer than 200 characters'],
    ['an empty keywords list',
      strictWith({ custom_detectors: { customer_no: { pattern: 'KD-\\d{6}' }, hr_term: { keywords: [] } } }),
      'custom_detectors.hr_term.keywords: must not be empty'],
    ['a keywords list that is not text',
      strictWith({ custom_detectors: { customer_no: { pattern: 'KD-\\d{6}' }, hr_term: { keywords: [1] } } }),
      'custom_detectors.hr_term.keywords: must be a list of text values'],
    ['an unknown detector field',
      strictWith({ custom_detectors: { customer_no: { pattern: 'KD-\\d{6}', flags: 'i' }, hr_term: { keywords: ['salary'] } } }),
      'custom_detectors.customer_no.flags: not a detector field'],
  ]

  it.each(oneProblem)('reports %s', (_, text, problem) => {
    expect(loadPolicy(text)).toEqual({ ok: false, problems: [problem] })
  })

  it.each(['', '   ', '\t'])('reports a blank keyword %j', (keyword) => {
    const text = strictWith({ custom_detectors: { customer_no: { pattern: 'KD-\\d{6}' }, hr_term: { keywords: ['salary', keyword] } } })
    expect(problemsOf(text)).toEqual(['custom_detectors.hr_term.keywords: must not contain an empty or whitespace-only keyword'])
  })

  it('accepts a pattern of exactly 200 characters', () => {
    const text = strictWith({ custom_detectors: { customer_no: { pattern: 'K'.repeat(200) }, hr_term: { keywords: ['salary'] } } })
    expect(loadPolicy(text).ok).toBe(true)
  })

  it.each(['https://shop-ai.openai.azure.com/', 'shop-ai.openai.azure.com/chat', 'shop ai.openai.azure.com', 'shop-ai.openai.azure.com:443'])(
    'reports approved_destinations entry %s as not a bare host name',
    (host) => {
      expect(problemsOf(strictWith({ approved_destinations: [host] }))).toEqual([
        `approved_destinations: "${host}" is not a bare host name such as shop-ai.openai.azure.com`,
      ])
    },
  )

  it('reports every problem, not only the first', () => {
    const text = strictWith({ never_send: ['ibna'], allowed_deployment_types: ['data_zone_EU'], retention_days: 30 })
    expect(problemsOf(text)).toHaveLength(3)
  })

  const unreadable: [string, string][] = [
    ['a duplicate key', `${STRICT_TEXT}\ncompany: Other GmbH\n`],
    ['a syntax error', 'never_send: [iban, card_number\n'],
    ['two documents', `${STRICT_TEXT}\n---\n${STRICT_TEXT}`],
    ['an alias bomb', 'a: &a [x,x]\nb: &b [*a,*a]\nc: &c [*b,*b]\nd: &d [*c,*c]\ne: &e [*d,*d]\nf: &f [*e,*e]\ng: &g [*f,*f]\nh: &h [*g,*g]\n'],
    ['an empty file', ''],
    ['plain text', 'just some text'],
    ['a YAML list', '- iban\n- email\n'],
  ]

  it.each(['schema_version: &a [*a]\n', 'never_send: &a [*a]\n', 'priority: &a {x: *a}\n', 'custom_detectors: &a {x: *a}\n'])(
    'returns problems, never a crash, for a value that refers to itself: %s',
    (text) => {
      expect(loadPolicy(text).ok).toBe(false)
    },
  )

  it.each(unreadable)('returns a problem, never a crash, for %s', (_, text) => {
    const problems = problemsOf(text)
    expect(problems).toHaveLength(1)
    expect(problems[0]).toMatch(/^file: /)
  })
})
