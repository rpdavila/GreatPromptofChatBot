import type { DeploymentType } from './policy'

// The Azure settings facts, as part D (src/settings/) reads them and part C
// (src/auditor/) judges them against the policy (ADR-0005, rule 1). Here so
// that neither part reaches into the other's folder (docs/contract.md
// section 1).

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
