import type { Event } from '../shared/event'
import type { Policy } from '../shared/policy'
import type { CheckResult, Finding } from '../shared/report'
import { destinationRecommendation, destinationSeen } from './wording'

// One finding per host that is not in approved_destinations, sorted by host.
// Host names do not depend on case (RFC 4343) and the policy loader accepts
// mixed case, so hosts are compared, grouped and shown in lower case. This
// check always runs: with no events it has no findings.
export function checkApprovedDestinations(events: Event[], policy: Policy): CheckResult {
  const approved = new Set(policy.approved_destinations.map((host) => host.toLowerCase()))
  const byHost = new Map<string, Event[]>()
  for (const event of events) {
    const host = event.destination.toLowerCase()
    if (approved.has(host)) continue
    byHost.set(host, [...(byHost.get(host) ?? []), event])
  }

  const value = `[${policy.approved_destinations.join(', ')}]`
  // The keys are distinct, so no two compare equal.
  const sorted = [...byHost].sort(([a], [b]) => (a < b ? -1 : 1))
  const findings: Finding[] = sorted.map(([host, sent]) => ({
    rule: 'approved_destinations',
    value,
    priority: policy.priority.approved_destinations,
    seen: destinationSeen(sent, host),
    recommendation: destinationRecommendation(host),
  }))
  return { rule: 'approved_destinations', ran: true, findings }
}
