import { readFile } from 'node:fs/promises'
import { buildReport } from '../auditor/report-builder'
import { createAudit } from '../gateway/audit'
import { createLocalFileStore } from '../gateway/event-store'
import { fixedSettings, OBSERVED_SETTINGS, UNREADABLE_SETTINGS, type SettingsSource } from '../gateway/settings-source'
import { createStandInGateway } from '../gateway/stand-in'
import type { Gateway } from '../shared/api'

// The one place that picks which implementation of each seam the server
// holds, from the process environment. Paths are relative to the directory
// the server is started in, the repository root for npm run dev.
//
//   EVENT_LOG_PATH  the local event log; default data/events.jsonl, which
//                   starts as a copy of samples/events.example.jsonl
//   AZURE_SETTINGS  observed (default) or unreadable: which fake settings
//                   the audit judges
export function createServerGateway(env: Record<string, string | undefined>): Gateway {
  const audit = createAudit({
    policies: {
      strict: () => readFile('samples/policy.strict.yaml', 'utf8'),
      relaxed: () => readFile('samples/policy.relaxed.yaml', 'utf8'),
    },
    events: createLocalFileStore(env.EVENT_LOG_PATH || 'data/events.jsonl', 'samples/events.example.jsonl'),
    settings: settingsFrom(env.AZURE_SETTINGS),
    buildReport,
  })
  // Chat stays on the stand-in until part B's chat endpoint is written.
  return { chat: createStandInGateway().chat, audit }
}

// A value nobody planned for stops the server at start rather than quietly
// auditing against settings nobody chose.
function settingsFrom(name: string | undefined): SettingsSource {
  if (name === undefined || name === '' || name === 'observed') return fixedSettings(OBSERVED_SETTINGS)
  if (name === 'unreadable') return fixedSettings(UNREADABLE_SETTINGS)
  throw new Error(`AZURE_SETTINGS must be observed or unreadable, not ${name}.`)
}
