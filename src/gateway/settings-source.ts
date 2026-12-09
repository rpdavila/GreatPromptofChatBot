import type { AzureSettings } from '../shared/azure-settings'

// Where an audit gets the Azure settings from. Part D's reader is one source,
// and it needs Azure; the two fakes below need nothing, so the gateway and its
// tests run without Azure. Which one a server holds is the server's choice.
export type SettingsSource = () => Promise<AzureSettings>

// What part D read from the demo's Azure resources (ADR-0004: GlobalStandard
// in germanywestcentral, the event log deleted after 180 days). With these the
// gateway reproduces samples/report.strict.example.json and
// samples/report.relaxed.example.json.
export const OBSERVED_SETTINGS: AzureSettings = {
  deployment: { ok: true, fact: { label: 'global', sku: 'GlobalStandard', location: 'germanywestcentral' } },
  retention: { ok: true, fact: { deleteAfterDays: 180 } },
}

// Both reads failed, so both Azure checks land under "could not run". The
// reasons say why, because they are shown on the report.
export const UNREADABLE_SETTINGS: AzureSettings = {
  deployment: { ok: false, reason: 'This server runs with fake Azure settings that stand for a failed read, so the deployment type was not read.' },
  retention: { ok: false, reason: 'This server runs with fake Azure settings that stand for a failed read, so the event log retention was not read.' },
}

export function fixedSettings(settings: AzureSettings): SettingsSource {
  return () => Promise.resolve(settings)
}
