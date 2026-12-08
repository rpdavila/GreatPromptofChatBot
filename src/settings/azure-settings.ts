import { ManagedIdentityCredential } from '@azure/identity'
import type { DeploymentType } from '../shared/policy'

// Part D (docs/contract.md section 1): reads the Azure settings two of the
// auditor's rules depend on and returns them as facts. Turning a fact into a
// finding is part C's work; this module never sees a policy.

// Everything this module needs, passed in. It reads no environment variable,
// so no configuration name is decided here: the names are a seam with part B
// (ADR-0004, Consequences) and are agreed where the server is wired up.
export type AzureSettingsTarget = {
  // The auditor's own user-assigned identity. ADR-0004: a credential built
  // without it falls back to AZURE_CLIENT_ID, which may be the gateway's, and
  // the gateway identity can write to the event log.
  auditorClientId: string
  subscriptionId: string
  resourceGroup: string
  openAiAccount: string
  // The deployment the gateway sends to, not one chosen from a listing
  // (ADR-0004, "Part D reads the deployment the gateway sends to").
  deployment: string
  storageAccount: string
  // Where the gateway writes the event log, starting with the container name,
  // e.g. "events/". A lifecycle rule's prefix must start with a container name.
  eventLogPrefix: string
  // A lifecycle rule deletes only the blob types it lists, and which type the
  // gateway writes is part B's choice.
  eventBlobType: 'blockBlob' | 'appendBlob'
}

// `label` is null when the deployment is none of the policy's three types, such
// as ProvisionedManaged, or DataZoneStandard outside an EU member nation. The
// raw sku and location are kept so the report can say what was seen.
export type DeploymentFact = { label: DeploymentType | null; sku: string; location: string }

// null means no enabled rule deletes the event log: it is kept forever.
export type RetentionFact = { deleteAfterDays: number | null }

export type SettingRead<T> = { ok: true; fact: T } | { ok: false; reason: string }

export type AzureSettings = {
  deployment: SettingRead<DeploymentFact>
  retention: SettingRead<RetentionFact>
}

// One GET against Azure Resource Manager, for a path starting at
// /subscriptions. The seam the tests replace: CI cannot reach Azure (ADR-0004).
export type ArmGet = (path: string) => Promise<Response>

// API versions read on 2026-12-08. 2024-10-01 is the newest version the REST
// reference documents for the two Cognitive Services GETs; the template
// reference lists newer ones, but no page shows them for these operations.
const COGNITIVE_SERVICES_API = '2024-10-01'
const STORAGE_API = '2026-09-01'

const DEPLOYMENT_READ = 'The Azure OpenAI deployment settings could not be read'
const RETENTION_READ = "The storage account's management policy could not be read"

// Azure regions physically in an EU member state, from
// https://learn.microsoft.com/azure/reliability/regions-list, read 2026-12-08.
// This is the company's strict reading of its own data_zone_eu label, not
// Microsoft's: Microsoft's EU Data Zone follows the EU Data Boundary, which can
// include EFTA countries such as Norway and Switzerland (ADR-0004). Trusting
// sku.name alone would silently widen the rule.
// swedensouth is left out: that page gives it no row of its own, so its
// country is not confirmed there. Missing a region reports a deviation that a
// person can check; listing a wrong one would hide one.
// Microsoft can add regions to a data zone without notice, so this list drifts.
const EU_MEMBER_NATION_REGIONS: ReadonlySet<string> = new Set([
  'austriaeast',
  'belgiumcentral',
  'denmarkeast',
  'francecentral',
  'francesouth',
  'germanynorth',
  'germanywestcentral',
  'italynorth',
  'northeurope',
  'polandcentral',
  'spaincentral',
  'swedencentral',
  'westeurope',
])

export function armGetAs(clientId: string): ArmGet {
  const credential = new ManagedIdentityCredential({ clientId })
  return async (path) => {
    const token = await credential.getToken('https://management.azure.com/.default')
    return fetch(`https://management.azure.com${path}`, {
      headers: { Authorization: `Bearer ${token.token}` },
    })
  }
}

export async function readAzureSettings(
  target: AzureSettingsTarget,
  get: ArmGet = armGetAs(target.auditorClientId),
): Promise<AzureSettings> {
  const [deployment, retention] = await Promise.all([readDeployment(target, get), readRetention(target, get)])
  return { deployment, retention }
}

async function readDeployment(target: AzureSettingsTarget, get: ArmGet): Promise<SettingRead<DeploymentFact>> {
  const account =
    `/subscriptions/${target.subscriptionId}/resourceGroups/${target.resourceGroup}` +
    `/providers/Microsoft.CognitiveServices/accounts/${target.openAiAccount}`
  const [deploymentAnswer, accountAnswer] = await Promise.all([
    getJson(get, `${account}/deployments/${target.deployment}?api-version=${COGNITIVE_SERVICES_API}`),
    getJson(get, `${account}?api-version=${COGNITIVE_SERVICES_API}`),
  ])

  // The account first: the deployment sits under it, so a wrong account name
  // or resource group fails both, and only the account's reason is the cause.
  for (const [answer, what] of [
    [accountAnswer, `no Azure OpenAI resource named ${target.openAiAccount} was found in ${target.resourceGroup}`],
    [deploymentAnswer, `no deployment named ${target.deployment} was found on ${target.openAiAccount}`],
  ] as const) {
    if (!('status' in answer)) return failed(DEPLOYMENT_READ, answer.reason)
    if (answer.status === 403) {
      return failed(DEPLOYMENT_READ, 'the auditor identity has no Reader role on the Azure OpenAI resource (403)')
    }
    if (answer.status === 404) return failed(DEPLOYMENT_READ, `${what} (404)`)
    if (answer.status !== 200) return failed(DEPLOYMENT_READ, `Azure answered ${answer.status}`)
  }

  const sku = field(field(bodyOf(deploymentAnswer), 'sku'), 'name')
  const location = field(bodyOf(accountAnswer), 'location')
  if (typeof sku !== 'string' || typeof location !== 'string') {
    return failed(DEPLOYMENT_READ, "Azure's answer did not have the expected shape")
  }
  return { ok: true, fact: { label: labelOf(sku, location), sku, location } }
}

// The mapping verified in ADR-0004 and docs/formats.md section 2.
function labelOf(sku: string, location: string): DeploymentType | null {
  if (sku === 'GlobalStandard') return 'global'
  if (sku === 'Standard') return 'regional'
  // No Microsoft page states the format of an account's location; its sample
  // is "westus". Lower case without spaces reads "Germany West Central" too.
  const region = location.toLowerCase().replaceAll(' ', '')
  if (sku === 'DataZoneStandard' && EU_MEMBER_NATION_REGIONS.has(region)) return 'data_zone_eu'
  return null
}

async function readRetention(target: AzureSettingsTarget, get: ArmGet): Promise<SettingRead<RetentionFact>> {
  const answer = await getJson(
    get,
    `/subscriptions/${target.subscriptionId}/resourceGroups/${target.resourceGroup}` +
      `/providers/Microsoft.Storage/storageAccounts/${target.storageAccount}` +
      `/managementPolicies/default?api-version=${STORAGE_API}`,
  )
  if (!('status' in answer)) return failed(RETENTION_READ, answer.reason)
  if (answer.status === 403) {
    return failed(RETENTION_READ, 'the auditor identity has no Reader role on the storage account (403)')
  }
  // What Azure answers for an account with no management policy is not
  // documented, and a wrong account name answers 404 as well. Reporting this
  // as "never deleted" would be a guess, so it stays could-not-run until a live
  // call shows which it is.
  if (answer.status === 404) {
    return failed(
      RETENTION_READ,
      `Azure found no management policy for ${target.storageAccount} (404). Either the account has no lifecycle rule, so the event log is never deleted, or the storage account, resource group or subscription is named wrongly`,
    )
  }
  if (answer.status !== 200) return failed(RETENTION_READ, `Azure answered ${answer.status}`)

  const rules = field(field(field(answer.body, 'properties'), 'policy'), 'rules')
  if (!Array.isArray(rules)) return failed(RETENTION_READ, "Azure's answer did not have the expected shape")

  const days = new Set<number>()
  for (const rule of rules) {
    const read = deleteDaysOf(rule, target)
    if (read === 'unexpected_shape') return failed(RETENTION_READ, "Azure's answer did not have the expected shape")
    if (read === null) continue
    if (typeof read === 'object') return failed(RETENTION_READ, read.reason)
    days.add(read)
  }

  if (days.size === 0) return { ok: true, fact: { deleteAfterDays: null } }
  if (days.size === 1) return { ok: true, fact: { deleteAfterDays: [...days][0] } }
  // Microsoft documents which action wins when one blob has several different
  // actions, not which of two delete rules with different days applies.
  // Any number chosen here would be reported as a fact.
  const listed = [...days].sort((a, b) => a - b).join(' and ')
  return failed(
    RETENTION_READ,
    `several lifecycle rules delete the event log, after ${listed} days, and Azure does not document which applies`,
  )
}

// The days after which this rule deletes the event log, null when the rule
// does not delete it, or a reason when it deletes on a condition not read here.
function deleteDaysOf(
  rule: unknown,
  target: AzureSettingsTarget,
): number | null | { reason: string } | 'unexpected_shape' {
  const name = field(rule, 'name')
  const enabled = field(rule, 'enabled')
  const definition = field(rule, 'definition')
  const filters = field(definition, 'filters')
  const blobTypes = field(filters, 'blobTypes')
  const prefixMatch = field(filters, 'prefixMatch')
  if (typeof name !== 'string' || !isStringArray(blobTypes)) return 'unexpected_shape'
  if (prefixMatch !== undefined && !isStringArray(prefixMatch)) return 'unexpected_shape'

  // enabled defaults to true (lifecycle-management-policy-structure, rule table).
  if (enabled === false) return null
  if (!blobTypes.includes(target.eventBlobType)) return null
  // No prefix means every blob in the account. Otherwise the rule covers the
  // whole event log only if the log's prefix starts with one of the rule's. A
  // rule whose prefix starts with the log's, such as "events/old", covers part
  // of it, and so does a rule filtered by blob index tags.
  const prefixes = prefixMatch ?? []
  const coversAll = prefixes.length === 0 || prefixes.some((p) => target.eventLogPrefix.startsWith(p))
  const coversPart = !coversAll && prefixes.some((p) => p.startsWith(target.eventLogPrefix))
  if (!coversAll && !coversPart) return null

  const del = field(field(field(definition, 'actions'), 'baseBlob'), 'delete')
  if (del === undefined) return null
  // How long the rest is kept cannot be read from this rule, and reporting
  // either its days or "never deleted" would state a guess as a fact.
  if (coversPart || field(filters, 'blobIndexMatch') !== undefined) {
    return { reason: `lifecycle rule ${name} deletes only part of the event log` }
  }
  const days = field(del, 'daysAfterModificationGreaterThan')
  if (typeof days === 'number') return days
  if (field(del, 'daysAfterCreationGreaterThan') !== undefined || field(del, 'daysAfterLastAccessTimeGreaterThan') !== undefined) {
    return { reason: `lifecycle rule ${name} deletes on creation or last access time, which the auditor does not read` }
  }
  return 'unexpected_shape'
}

type Answer = { status: number; body: unknown } | { reason: string }

async function getJson(get: ArmGet, path: string): Promise<Answer> {
  let response: Response
  try {
    response = await get(path)
  } catch {
    // The error itself is not repeated: it can carry a token endpoint's
    // address or a library's internals, and the reason is shown to staff.
    return { reason: 'no answer from Azure: signing in as the auditor identity or the request failed' }
  }
  if (response.status !== 200) return { status: response.status, body: undefined }
  try {
    return { status: 200, body: await response.json() }
  } catch {
    return { reason: "Azure's answer was not JSON" }
  }
}

function bodyOf(answer: Answer): unknown {
  return 'body' in answer ? answer.body : undefined
}

function failed<T>(what: string, why: string): SettingRead<T> {
  return { ok: false, reason: `${what}: ${why}` }
}

function field(value: unknown, key: string): unknown {
  return isPlainObject(value) ? value[key] : undefined
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}
