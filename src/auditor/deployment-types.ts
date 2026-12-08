import type { DeploymentFact, SettingRead } from '../shared/azure-settings'
import type { Policy } from '../shared/policy'
import type { CheckResult } from '../shared/report'
import { deploymentRecommendation, deploymentSeen } from './wording'

// The deployment part D read, against allowed_deployment_types. A deployment
// whose label is null is none of the policy's three types, so it is never
// allowed. A read that failed is could-not-run with part D's own reason.
export function checkDeploymentTypes(read: SettingRead<DeploymentFact>, policy: Policy): CheckResult {
  if (!read.ok) return { rule: 'allowed_deployment_types', ran: false, reason: read.reason }
  const { label } = read.fact
  const allowed = policy.allowed_deployment_types
  if (label !== null && allowed.includes(label)) return { rule: 'allowed_deployment_types', ran: true, findings: [] }
  return {
    rule: 'allowed_deployment_types',
    ran: true,
    findings: [
      {
        rule: 'allowed_deployment_types',
        value: `[${allowed.join(', ')}]`,
        priority: policy.priority.allowed_deployment_types,
        seen: deploymentSeen(read.fact),
        recommendation: deploymentRecommendation(label, allowed),
      },
    ],
  }
}
