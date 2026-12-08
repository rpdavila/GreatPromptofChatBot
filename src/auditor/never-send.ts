import type { Event } from '../shared/event'
import type { Policy } from '../shared/policy'
import type { CheckResult, Finding } from '../shared/report'
import { neverSendRecommendation, neverSendSeen } from './wording'

// One finding per never_send category that appears in any event, in the order
// the policy lists them. A category that is detected but not in never_send is
// not a deviation (docs/formats.md section 2). This check always runs: with no
// events it has no findings, and the report says how many events it examined.
export function checkNeverSend(events: Event[], policy: Policy): CheckResult {
  const findings: Finding[] = []
  for (const category of policy.never_send) {
    const matching = events.filter((event) => event.categories.includes(category))
    if (matching.length === 0) continue
    findings.push({
      rule: 'never_send',
      value: `[${category}]`,
      priority: policy.priority.never_send,
      seen: neverSendSeen(matching, category),
      recommendation: neverSendRecommendation(category),
    })
  }
  return { rule: 'never_send', ran: true, findings }
}
