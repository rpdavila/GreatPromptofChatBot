import type { RetentionFact, SettingRead } from '../shared/azure-settings'
import type { Policy } from '../shared/policy'
import type { CheckResult } from '../shared/report'
import { retentionRecommendation, retentionSeen } from './wording'

// The event log's delete-after days part D read, against
// max_log_retention_days. Equal is within the max: the setting states the
// company's own number. null, no rule deletes the log, is a deviation under
// every policy (ADR-0005). A read that failed is could-not-run with part D's
// own reason.
export function checkLogRetention(read: SettingRead<RetentionFact>, policy: Policy): CheckResult {
  if (!read.ok) return { rule: 'max_log_retention_days', ran: false, reason: read.reason }
  const days = read.fact.deleteAfterDays
  const max = policy.max_log_retention_days
  if (days !== null && days <= max) return { rule: 'max_log_retention_days', ran: true, findings: [] }
  return {
    rule: 'max_log_retention_days',
    ran: true,
    findings: [
      {
        rule: 'max_log_retention_days',
        value: String(max),
        priority: policy.priority.max_log_retention_days,
        seen: retentionSeen(days),
        recommendation: retentionRecommendation(days, max),
      },
    ],
  }
}
