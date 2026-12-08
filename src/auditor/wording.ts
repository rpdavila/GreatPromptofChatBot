import type { DeploymentFact } from '../shared/azure-settings'
import type { Event } from '../shared/event'
import { DEPLOYMENT_TYPES } from '../shared/policy'
import type { DeploymentType } from '../shared/policy'

// Every sentence a finding from these checks carries lives here, so the wording
// can be changed in one place. Recommendations tell the company what it could
// do; they never call anything approved or not approved (docs/project-brief.md).

const MAX_LISTED_STAFF = 5

// Readable names for the three built-in categories only. A company's own
// category is quoted by its policy name: the policy has no label field, and a
// new detector must not need a code change (docs/project-brief.md). A Map, so a
// custom category called "constructor" cannot find an inherited property.
const BUILT_IN_NAMES = new Map([
  ['iban', { one: 'an IBAN', many: 'IBANs' }],
  ['card_number', { one: 'a card number', many: 'card numbers' }],
  ['email', { one: 'an email address', many: 'email addresses' }],
])

export function neverSendSeen(events: Event[], category: string): string {
  return `${whoSent(events)} contained ${BUILT_IN_NAMES.get(category)?.one ?? category}`
}

export function neverSendRecommendation(category: string): string {
  return `Tell staff not to send ${BUILT_IN_NAMES.get(category)?.many ?? category} to the AI`
}

export function destinationSeen(events: Event[], host: string): string {
  return `${whoSent(events)} went to ${host}, which is not in approved_destinations`
}

export function destinationRecommendation(host: string): string {
  return `Stop requests to ${host}, or add it to approved_destinations if the company decides to`
}

// "9 requests from 7 staff members (staff-01, ..., staff-05 and 2 others)":
// one event is one request, and staff IDs are distinct, sorted as plain text.
function whoSent(events: Event[]): string {
  const staff = [...new Set(events.map((event) => event.user))].sort()
  return `${count(events.length, 'request', 'requests')} from ${count(staff.length, 'staff member', 'staff members')} (${listStaff(staff)})`
}

function listStaff(staff: string[]): string {
  const listed = staff.slice(0, MAX_LISTED_STAFF)
  const others = staff.length - listed.length
  if (others > 0) return `${listed.join(', ')} and ${count(others, 'other', 'others')}`
  if (listed.length === 1) return listed[0]
  return `${listed.slice(0, -1).join(', ')} and ${listed[listed.length - 1]}`
}

// "regional", "data_zone_eu or regional", "global, data_zone_eu or regional".
function oneOf(items: readonly string[]): string {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}`
}

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`
}

// The location is named only when the label is null: then the account's
// location is why a DataZoneStandard deployment is not data_zone_eu, and for
// the other skus it decides nothing.
export function deploymentSeen(fact: DeploymentFact): string {
  if (fact.label === null) {
    return `The Azure OpenAI deployment is ${fact.sku} on an account in ${fact.location}, which is none of ${oneOf(DEPLOYMENT_TYPES)}`
  }
  return `The Azure OpenAI deployment is ${fact.sku}, which is ${fact.label}, not in allowed_deployment_types`
}

export function deploymentRecommendation(label: DeploymentType | null, allowed: readonly DeploymentType[]): string {
  // A null label is none of the three types, so it cannot be added to the list.
  if (allowed.length === 0) {
    return label === null
      ? `Move the deployment to ${oneOf(DEPLOYMENT_TYPES)}, and add that type to allowed_deployment_types if the company decides to`
      : "Add the deployment's type to allowed_deployment_types if the company decides to"
  }
  const move = `Move the deployment to ${oneOf(allowed)}`
  return label === null ? move : `${move}, or add ${label} to allowed_deployment_types if the company decides to`
}

// "Is set to", not "deletes": the auditor reads a setting and does not see
// what Azure actually removed.
export function retentionSeen(deleteAfterDays: number | null): string {
  if (deleteAfterDays === null) {
    return 'No enabled lifecycle rule is set to delete the event log, so nothing in the settings removes it'
  }
  return `The storage account is set to delete the event log after ${count(deleteAfterDays, 'day', 'days')}, more than max_log_retention_days`
}

export function retentionRecommendation(deleteAfterDays: number | null, max: number): string {
  if (deleteAfterDays === null) return `Add a lifecycle rule that deletes the event log after ${count(max, 'day', 'days')} or fewer`
  return `Set the storage account to delete the event log after ${count(max, 'day', 'days')} or fewer, or raise max_log_retention_days if the company decides to`
}

// The report's warnings, in the order they appear. Each one stops a result from
// being read as clean when it is not, and says what to do about it.
export const NO_EVENTS_WARNING =
  'No events were found in this period, so nothing was checked against the policy. This is not a clean result. This audit cannot tell whether no AI requests were made or the gateway was not logging. Check that the gateway is logging, then run the audit again.'

// The unreadable lines are counted across the whole log, because a line that
// could not be read has no time (docs/contract.md), hence "may fall".
export function onlyUnreadableWarning(unreadable: number): string {
  const lines = unreadable === 1
    ? '1 line in the event log could not be read, and it may fall in this period'
    : `${unreadable} lines in the event log could not be read, and some of them may fall in this period`
  return `No readable events were found in this period. ${lines}. This is not a clean result.`
}

export const EMPTY_NEVER_SEND_WARNING =
  'The policy lists no data types that must never be sent (never_send is empty), so none was checked. If that is not intended, add them to never_send in the policy file.'

export const EMPTY_APPROVED_DESTINATIONS_WARNING =
  'The policy lists no approved destinations (approved_destinations is empty), so every destination is reported. If that is not intended, add them to approved_destinations in the policy file.'

export const EMPTY_ALLOWED_DEPLOYMENT_TYPES_WARNING =
  'The policy lists no allowed deployment types (allowed_deployment_types is empty), so any deployment is reported. If that is not intended, add them to allowed_deployment_types in the policy file.'
