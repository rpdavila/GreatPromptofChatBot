import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { checkDeploymentTypes } from '../../src/auditor/deployment-types'
import { loadPolicy } from '../../src/auditor/policy-loader'
import type { DeploymentFact, SettingRead } from '../../src/shared/azure-settings'
import type { Policy } from '../../src/shared/policy'

function policy(changes: Partial<Policy> = {}): Policy {
  const text = readFileSync(new URL('../../samples/policy.strict.yaml', import.meta.url), 'utf8')
  const result = loadPolicy(text)
  if (!result.ok) throw new Error(result.problems.join('; '))
  return { ...result.policy, ...changes }
}

function read(fact: DeploymentFact): SettingRead<DeploymentFact> {
  return { ok: true, fact }
}

const GLOBAL: DeploymentFact = { label: 'global', sku: 'GlobalStandard', location: 'germanywestcentral' }
const NORWAY: DeploymentFact = { label: null, sku: 'DataZoneStandard', location: 'norwayeast' }

describe('checkDeploymentTypes', () => {
  it('runs with no findings when the deployment type is allowed', () => {
    const fact: DeploymentFact = { label: 'data_zone_eu', sku: 'DataZoneStandard', location: 'germanywestcentral' }
    expect(checkDeploymentTypes(read(fact), policy())).toStrictEqual({
      rule: 'allowed_deployment_types',
      ran: true,
      findings: [],
    })
  })

  it('reports a type that is not in the list, quoting the whole list and its priority', () => {
    expect(checkDeploymentTypes(read(GLOBAL), policy())).toStrictEqual({
      rule: 'allowed_deployment_types',
      ran: true,
      findings: [
        {
          rule: 'allowed_deployment_types',
          value: '[data_zone_eu, regional]',
          priority: 'high',
          seen: 'The Azure OpenAI deployment is GlobalStandard, which is global, not in allowed_deployment_types',
          recommendation:
            'Move the deployment to data_zone_eu or regional, or add global to allowed_deployment_types if the company decides to',
        },
      ],
    })
  })

  it('reports a deployment that is none of the three types, naming the location', () => {
    const result = checkDeploymentTypes(read(NORWAY), policy())
    expect(result.ran && result.findings.map((finding) => [finding.seen, finding.recommendation])).toStrictEqual([
      [
        'The Azure OpenAI deployment is DataZoneStandard on an account in norwayeast, which is none of global, data_zone_eu or regional',
        'Move the deployment to data_zone_eu or regional',
      ],
    ])
  })

  it('reports a null label even when every type is allowed', () => {
    const result = checkDeploymentTypes(read(NORWAY), policy({ allowed_deployment_types: ['global', 'data_zone_eu', 'regional'] }))
    expect(result.ran && result.findings.map((finding) => finding.recommendation)).toStrictEqual([
      'Move the deployment to global, data_zone_eu or regional',
    ])
  })

  it('names a single allowed type without "or"', () => {
    const result = checkDeploymentTypes(read(GLOBAL), policy({ allowed_deployment_types: ['regional'] }))
    expect(result.ran && result.findings.map((finding) => [finding.value, finding.recommendation])).toStrictEqual([
      ['[regional]', 'Move the deployment to regional, or add global to allowed_deployment_types if the company decides to'],
    ])
  })

  it('takes the priority from the policy', () => {
    const priority = { ...policy().priority, allowed_deployment_types: 'medium' as const }
    const result = checkDeploymentTypes(read(GLOBAL), policy({ priority }))
    expect(result.ran && result.findings.map((finding) => finding.priority)).toStrictEqual(['medium'])
  })

  describe('with an empty allowed_deployment_types', () => {
    it('reports any deployment and recommends adding its type', () => {
      const result = checkDeploymentTypes(read(GLOBAL), policy({ allowed_deployment_types: [] }))
      expect(result.ran && result.findings.map((finding) => [finding.value, finding.recommendation])).toStrictEqual([
        ['[]', "Add the deployment's type to allowed_deployment_types if the company decides to"],
      ])
    })

    it('recommends moving a deployment that is none of the three types, since its type cannot be added', () => {
      const result = checkDeploymentTypes(read(NORWAY), policy({ allowed_deployment_types: [] }))
      expect(result.ran && result.findings.map((finding) => finding.recommendation)).toStrictEqual([
        'Move the deployment to global, data_zone_eu or regional, and add that type to allowed_deployment_types if the company decides to',
      ])
    })
  })

  it("is could not run with part D's reason, unchanged, when the read failed", () => {
    const reason = 'The Azure OpenAI deployment settings could not be read: the auditor identity has no Reader role on the Azure OpenAI resource (403)'
    expect(checkDeploymentTypes({ ok: false, reason }, policy())).toStrictEqual({
      rule: 'allowed_deployment_types',
      ran: false,
      reason,
    })
  })
})
