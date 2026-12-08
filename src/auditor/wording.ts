import type { Event } from '../shared/event'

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

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`
}

// The reason a check that is not built yet gives (part C step 4). It goes away
// with the code path that uses it, when the Azure checks arrive.
export const NOT_BUILT_YET = 'This check is not part of the auditor yet, so the Azure settings it needs were not read'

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
