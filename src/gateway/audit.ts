import type { AuditRequest, AuditResponse, Gateway, PolicyName } from '../shared/api'
import type { AzureSettings } from '../shared/azure-settings'
import type { Report } from '../shared/report'
import { isUtcTimestamp } from '../shared/time'
import type { EventStore } from './event-store'
import type { SettingsSource } from './settings-source'

// Part C's buildReport, by its shape. Passed in rather than imported, because
// a part does not reach into another part's folder (docs/contract.md
// section 1); src/server/ hands over the real one.
export type BuildReport = (
  policyText: string,
  eventsText: string,
  period: { from: string; to: string },
  settings: AzureSettings,
) => Report

export type AuditDependencies = {
  // One reader per policy name: the keys are the names an audit may ask for,
  // so the caller never chooses a path (docs/contract.md section 3).
  policies: Record<PolicyName, () => Promise<string>>
  // The audit only reads the log.
  events: Pick<EventStore, 'read'>
  settings: SettingsSource
  buildReport: BuildReport
}

export function createAudit(dependencies: AuditDependencies): Gateway['audit'] {
  return async (request: AuditRequest): Promise<AuditResponse> => {
    // hasOwn, not `in`: a name such as "__proto__" must not reach a property
    // this code did not put there.
    if (!Object.hasOwn(dependencies.policies, request.policy)) {
      return { ok: false, code: 'bad_request', message: `There is no policy called ${request.policy}.` }
    }
    const periodProblem = checkPeriod(request)
    if (periodProblem) return { ok: false, code: 'bad_request', message: periodProblem }

    let eventsText: string
    try {
      eventsText = await dependencies.events.read()
    } catch {
      // What was thrown is not repeated: it can carry a path or a storage URL.
      return { ok: false, code: 'upstream_unavailable', message: 'The event log could not be read. Try again, and tell the team if it keeps happening.' }
    }

    const policyText = await dependencies.policies[request.policy]()
    const settings = await dependencies.settings()
    const period = { from: request.from, to: request.to }
    return { ok: true, report: dependencies.buildReport(policyText, eventsText, period, settings) }
  }
}

// The period rule the report builder trusts its caller to have applied
// (src/auditor/report-builder.ts): both ends a real UTC timestamp, as in the
// event log, and the start before the end.
function checkPeriod({ from, to }: AuditRequest): string | null {
  if (!isUtcTimestamp(from) || !isUtcTimestamp(to)) {
    return 'The period needs a start and an end in UTC, such as 2026-11-01T00:00:00Z.'
  }
  if (Date.parse(from) >= Date.parse(to)) return 'The start of the period must be before its end.'
  return null
}
