import type { AzureSettings } from '../shared/azure-settings'
import type { Event } from '../shared/event'
import { PRIORITIES, RULES } from '../shared/policy'
import type { CheckResult, Report } from '../shared/report'
import { checkApprovedDestinations } from './approved-destinations'
import { checkDeploymentTypes } from './deployment-types'
import { readEvents } from './event-reader'
import { checkLogRetention } from './log-retention'
import { checkNeverSend } from './never-send'
import { loadPolicy } from './policy-loader'
import {
  EMPTY_ALLOWED_DEPLOYMENT_TYPES_WARNING,
  EMPTY_APPROVED_DESTINATIONS_WARNING,
  EMPTY_NEVER_SEND_WARNING,
  NO_EVENTS_WARNING,
  onlyUnreadableWarning,
} from './wording'

// The audit in one call: a policy file, an event log, a period and the Azure
// settings part D read become the Report the front end shows. The caller
// (part B) has already refused a period that is not one (docs/contract.md
// section 3), so the period is trusted here. The settings are required: a read
// that failed arrives as ok: false with its reason, so no caller can skip the
// two Azure checks by leaving them out.
export function buildReport(
  policyText: string,
  eventsText: string,
  period: { from: string; to: string },
  settings: AzureSettings,
): Report {
  const loaded = loadPolicy(policyText)
  // No audit runs on rules it could only partly read, so the log is not read.
  if (!loaded.ok) return { status: 'policy_invalid', schema_version: 1, policy_problems: loaded.problems }
  const policy = loaded.policy

  const read = readEvents(eventsText)
  const events = read.events.filter(inPeriod(period))

  const results: CheckResult[] = [
    checkApprovedDestinations(events, policy),
    checkNeverSend(events, policy),
    checkDeploymentTypes(settings.deployment, policy),
    checkLogRetention(settings.retention, policy),
  ].sort((a, b) => RULES.indexOf(a.rule) - RULES.indexOf(b.rule))

  const warnings: string[] = []
  if (events.length === 0) {
    const unreadable = Object.values(read.unreadable).reduce((sum, n) => sum + n, 0)
    warnings.push(unreadable === 0 ? NO_EVENTS_WARNING : onlyUnreadableWarning(unreadable))
  }
  if (policy.never_send.length === 0) warnings.push(EMPTY_NEVER_SEND_WARNING)
  if (policy.approved_destinations.length === 0) warnings.push(EMPTY_APPROVED_DESTINATIONS_WARNING)
  if (policy.allowed_deployment_types.length === 0) warnings.push(EMPTY_ALLOWED_DEPLOYMENT_TYPES_WARNING)

  return {
    status: 'audited',
    schema_version: 1,
    company: policy.company,
    warnings,
    period,
    events_examined: events.length,
    unreadable_events: read.unreadable,
    checks_run: results.filter((result) => result.ran).map((result) => result.rule),
    // Array sort is stable, so within one priority the findings keep the rule
    // order above and each check's own order.
    findings: results
      .flatMap((result) => (result.ran ? result.findings : []))
      .sort((a, b) => PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority)),
    checks_that_could_not_run: results.flatMap((result) => (result.ran ? [] : [{ rule: result.rule, reason: result.reason }])),
  }
}

// From included, to excluded, compared as instants rather than as text: the
// event reader accepts fractional seconds, and "00:00:00.5Z" sorts before
// "00:00:00Z" as text. Date.parse keeps milliseconds and, on Node 22, cuts any
// further digits rather than rounding them up (observed on v22.23.1), so an
// event never crosses either edge of the period.
function inPeriod(period: { from: string; to: string }): (event: Event) => boolean {
  const from = Date.parse(period.from)
  const to = Date.parse(period.to)
  return (event) => {
    const time = Date.parse(event.time)
    return time >= from && time < to
  }
}
