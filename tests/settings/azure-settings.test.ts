import { describe, expect, it, vi } from 'vitest'
import { armGetAs, readAzureSettings, type AzureSettingsTarget } from '../../src/settings/azure-settings'

const credentialOptions = vi.hoisted(() => [] as unknown[])

vi.mock('@azure/identity', () => ({
  ManagedIdentityCredential: class {
    constructor(options: unknown) {
      credentialOptions.push(options)
    }
    getToken() {
      return Promise.resolve({ token: 'fake-token', expiresOnTimestamp: 0 })
    }
  },
}))

const TARGET: AzureSettingsTarget = {
  auditorClientId: 'auditor-client-id',
  subscriptionId: 'sub',
  resourceGroup: 'rg',
  openAiAccount: 'shop-ai',
  deployment: 'chat',
  storageAccount: 'shoplogs',
  eventLogPrefix: 'events/',
  eventBlobType: 'appendBlob',
}

const ACCOUNT = '/subscriptions/sub/resourceGroups/rg/providers/Microsoft.CognitiveServices/accounts/shop-ai'
const DEPLOYMENT_PATH = `${ACCOUNT}/deployments/chat?api-version=2024-10-01`
const ACCOUNT_PATH = `${ACCOUNT}?api-version=2024-10-01`
const POLICY_PATH =
  '/subscriptions/sub/resourceGroups/rg/providers/Microsoft.Storage/storageAccounts/shoplogs/managementPolicies/default?api-version=2026-09-01'

type Reply = { status: number; body?: unknown } | 'throw'

function azure(replies: Partial<Record<string, Reply>>) {
  return async (path: string): Promise<Response> => {
    const reply = replies[path]
    if (reply === undefined) throw new Error(`unexpected path ${path}`)
    if (reply === 'throw') throw new Error('token endpoint http://169.254.169.254 refused')
    return new Response(reply.body === undefined ? null : JSON.stringify(reply.body), { status: reply.status })
  }
}

function deployedAs(sku: string, location: string): Partial<Record<string, Reply>> {
  return {
    [DEPLOYMENT_PATH]: { status: 200, body: { sku: { name: sku, capacity: 1 } } },
    [ACCOUNT_PATH]: { status: 200, body: { location } },
  }
}

function rule(definition: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  return { name: 'r', type: 'Lifecycle', definition, ...extra }
}

function deleteAfter(days: number, filters: Record<string, unknown> = {}) {
  return rule({
    filters: { blobTypes: ['appendBlob'], ...filters },
    actions: { baseBlob: { delete: { daysAfterModificationGreaterThan: days } } },
  })
}

function withRules(...rules: unknown[]): Partial<Record<string, Reply>> {
  return {
    ...deployedAs('GlobalStandard', 'germanywestcentral'),
    [POLICY_PATH]: { status: 200, body: { properties: { policy: { rules } } } },
  }
}

describe('readAzureSettings: deployment', () => {
  it.each([
    ['GlobalStandard', 'germanywestcentral', 'global'],
    ['Standard', 'germanywestcentral', 'regional'],
    ['DataZoneStandard', 'germanywestcentral', 'data_zone_eu'],
    ['DataZoneStandard', 'Germany West Central', 'data_zone_eu'],
    // Inside Microsoft's EU Data Zone, outside an EU member nation (ADR-0004).
    ['DataZoneStandard', 'norwayeast', null],
    ['ProvisionedManaged', 'germanywestcentral', null],
  ])('%s in %s is %s', async (sku, location, label) => {
    const { deployment } = await readAzureSettings(TARGET, azure({ ...withRules(), ...deployedAs(sku, location) }))
    expect(deployment).toEqual({ ok: true, fact: { label, sku, location } })
  })

  it('names the missing Reader role on a 403', async () => {
    const { deployment } = await readAzureSettings(TARGET, azure({ ...withRules(), [DEPLOYMENT_PATH]: { status: 403 } }))
    expect(deployment).toEqual({
      ok: false,
      reason:
        'The Azure OpenAI deployment settings could not be read: the auditor identity has no Reader role on the Azure OpenAI resource (403)',
    })
  })

  it('names what was not found on a 404', async () => {
    const missingDeployment = await readAzureSettings(TARGET, azure({ ...withRules(), [DEPLOYMENT_PATH]: { status: 404 } }))
    expect(missingDeployment.deployment).toMatchObject({ ok: false, reason: expect.stringContaining('no deployment named chat') })
    // A missing account fails the deployment under it too, as Azure would.
    const missingAccount = await readAzureSettings(
      TARGET,
      azure({ ...withRules(), [ACCOUNT_PATH]: { status: 404 }, [DEPLOYMENT_PATH]: { status: 404 } }),
    )
    expect(missingAccount.deployment).toMatchObject({ ok: false, reason: expect.stringContaining('no Azure OpenAI resource named shop-ai') })
  })

  it('does not repeat the error when the request fails', async () => {
    const { deployment } = await readAzureSettings(TARGET, azure({ ...withRules(), [DEPLOYMENT_PATH]: 'throw' }))
    expect(deployment.ok).toBe(false)
    expect(JSON.stringify(deployment)).not.toContain('169.254')
  })

  it('refuses an answer without a sku name', async () => {
    const { deployment } = await readAzureSettings(TARGET, azure({ ...withRules(), [DEPLOYMENT_PATH]: { status: 200, body: {} } }))
    expect(deployment).toMatchObject({ ok: false, reason: expect.stringContaining('expected shape') })
  })
})

describe('readAzureSettings: retention', () => {
  async function retention(replies: Partial<Record<string, Reply>>) {
    return (await readAzureSettings(TARGET, azure(replies))).retention
  }

  it('reads the delete-after days of the rule covering the event log', async () => {
    expect(await retention(withRules(deleteAfter(180, { prefixMatch: ['events/'] })))).toEqual({
      ok: true,
      fact: { deleteAfterDays: 180 },
    })
  })

  it('counts a rule with no prefix, and a prefix the event log starts with', async () => {
    expect(await retention(withRules(deleteAfter(90)))).toEqual({ ok: true, fact: { deleteAfterDays: 90 } })
    expect(await retention(withRules(deleteAfter(90, { prefixMatch: ['ev'] })))).toEqual({ ok: true, fact: { deleteAfterDays: 90 } })
  })

  it('is never deleted when the only delete rule covers another prefix', async () => {
    expect(await retention(withRules(deleteAfter(7, { prefixMatch: ['tmp/'] })))).toEqual({
      ok: true,
      fact: { deleteAfterDays: null },
    })
  })

  it('could not run when a delete rule covers only part of the event log', async () => {
    const partOnly = {
      ok: false,
      reason: "The storage account's management policy could not be read: lifecycle rule r deletes only part of the event log",
    }
    expect(await retention(withRules(deleteAfter(7, { prefixMatch: ['events/old'] })))).toEqual(partOnly)
    // A log prefix written without the slash is narrower than the container rule.
    expect(
      await readAzureSettings({ ...TARGET, eventLogPrefix: 'events' }, azure(withRules(deleteAfter(180, { prefixMatch: ['events/'] })))),
    ).toMatchObject({ retention: partOnly })
    expect(await retention(withRules(deleteAfter(30, { blobIndexMatch: [{ name: 'kind', op: '==', value: 'x' }] })))).toEqual(partOnly)
  })

  it('ignores a disabled rule, and a rule for another blob type', async () => {
    const disabled = { ...deleteAfter(30), enabled: false }
    const blockOnly = deleteAfter(30, { blobTypes: ['blockBlob'] })
    expect(await retention(withRules(disabled, blockOnly))).toEqual({ ok: true, fact: { deleteAfterDays: null } })
  })

  it('is never deleted when the matching rule only moves blobs to another tier', async () => {
    const tierOnly = rule({
      filters: { blobTypes: ['appendBlob'] },
      actions: { baseBlob: { tierToCool: { daysAfterModificationGreaterThan: 30 } } },
    })
    expect(await retention(withRules(tierOnly))).toEqual({ ok: true, fact: { deleteAfterDays: null } })
  })

  it('could not run when two rules delete after different days', async () => {
    expect(await retention(withRules(deleteAfter(180), deleteAfter(90)))).toEqual({
      ok: false,
      reason:
        "The storage account's management policy could not be read: several lifecycle rules delete the event log, after 90 and 180 days, and Azure does not document which applies",
    })
  })

  it('reads two rules that agree as one', async () => {
    expect(await retention(withRules(deleteAfter(90), deleteAfter(90)))).toEqual({ ok: true, fact: { deleteAfterDays: 90 } })
  })

  it('could not run when a rule deletes on creation time', async () => {
    const byCreation = rule({
      filters: { blobTypes: ['appendBlob'] },
      actions: { baseBlob: { delete: { daysAfterCreationGreaterThan: 30 } } },
    })
    expect(await retention(withRules(byCreation))).toMatchObject({
      ok: false,
      reason: expect.stringContaining('deletes on creation or last access time'),
    })
  })

  it('could not run on a 404, naming both explanations', async () => {
    const result = await retention({ ...withRules(), [POLICY_PATH]: { status: 404 } })
    expect(result).toMatchObject({ ok: false, reason: expect.stringContaining('never deleted, or the storage account, resource group or subscription is named wrongly') })
  })

  it('names the missing Reader role on a 403', async () => {
    expect(await retention({ ...withRules(), [POLICY_PATH]: { status: 403 } })).toEqual({
      ok: false,
      reason:
        "The storage account's management policy could not be read: the auditor identity has no Reader role on the storage account (403)",
    })
  })

  it('refuses a rule without blob types', async () => {
    const result = await retention(withRules(rule({ actions: {} })))
    expect(result).toMatchObject({ ok: false, reason: expect.stringContaining('expected shape') })
  })
})

describe('armGetAs', () => {
  it('builds the credential from exactly the client ID it was given', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    try {
      await armGetAs('auditor-client-id')('/subscriptions/sub')
    } finally {
      vi.unstubAllGlobals()
    }
    expect(credentialOptions).toEqual([{ clientId: 'auditor-client-id' }])
    expect(fetchMock).toHaveBeenCalledWith('https://management.azure.com/subscriptions/sub', {
      headers: { Authorization: 'Bearer fake-token' },
    })
  })
})
