import { AzureCliCredential } from '@azure/identity'
import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { loadPolicy } from '../auditor/policy-loader'
import { buildReport } from '../auditor/report-builder'
import { createAudit } from '../gateway/audit'
import { createChat } from '../gateway/chat'
import { createDetector } from '../gateway/detectors'
import { createLocalFileStore } from '../gateway/event-store'
import { createAzureOpenAIClient, createFakeModelClient, MODEL_TIMEOUT_MS, type ModelClient } from '../gateway/model-client'
import { fixedSettings, OBSERVED_SETTINGS, UNREADABLE_SETTINGS, type SettingsSource } from '../gateway/settings-source'
import type { Gateway, PolicyName } from '../shared/api'
import type { CustomDetector } from '../shared/policy'

// The one place that picks which implementation of each seam the server
// holds, from the process environment. Paths are relative to the directory
// the server is started in, the repository root for npm run dev.
//
//   EVENT_LOG_PATH  the local event log; default data/events.jsonl, which
//                   starts as a copy of samples/events.example.jsonl
//   AZURE_SETTINGS  observed (default) or unreadable: which fake settings
//                   the audit judges
//   DEV_STAFF_ID    the fake staff ID every chat event records; default
//                   staff-dev. Refused when NODE_ENV is production.
//   AZURE_OPENAI_ENDPOINT, AZURE_OPENAI_DEPLOYMENT, AZURE_OPENAI_API_VERSION
//                   all three: chats go to that deployment, signed in as
//                   whoever ran az login (ADR-0010). None: the fake model.
const POLICY_FILES: Record<PolicyName, string> = {
  strict: 'samples/policy.strict.yaml',
  relaxed: 'samples/policy.relaxed.yaml',
}

export function createServerGateway(env: Record<string, string | undefined>): Gateway {
  const events = createLocalFileStore(env.EVENT_LOG_PATH || 'data/events.jsonl', 'samples/events.example.jsonl')
  const chat = createChat({
    detect: createDetector(
      customDetectorsOf({
        strict: readFileSync(POLICY_FILES.strict, 'utf8'),
        relaxed: readFileSync(POLICY_FILES.relaxed, 'utf8'),
      }),
    ),
    events,
    model: modelFrom(env),
    staffId: devStaffId(env),
  })
  const audit = createAudit({
    policies: {
      strict: () => readFile(POLICY_FILES.strict, 'utf8'),
      relaxed: () => readFile(POLICY_FILES.relaxed, 'utf8'),
    },
    events,
    settings: settingsFrom(env.AZURE_SETTINGS),
    buildReport,
  })
  return { chat, audit }
}

// The real staff ID comes from a header only App Service sets
// (docs/contract.md section 4, decision 3), and nothing reads it yet. Until
// then every chat records this fake one. It must never be accepted where real
// people chat, so a production process refuses to start with it.
function devStaffId(env: Record<string, string | undefined>): string {
  if (env.NODE_ENV === 'production') {
    throw new Error(
      'NODE_ENV is production, and nothing reads the real staff ID yet: the development-only fake (DEV_STAFF_ID, default staff-dev) is refused.',
    )
  }
  return env.DEV_STAFF_ID || 'staff-dev'
}

// Read once, when the server starts, while the audit reads a policy on each
// request: a policy edit reaches the chat's detectors after a restart.
// An audit may run under either policy, so the gateway looks for every
// category either one names; otherwise a never_send rule could judge a
// category nobody looked for. The same name defined two ways cannot be both.
export function customDetectorsOf(policyTexts: Record<PolicyName, string>): Record<string, CustomDetector> {
  const union: Record<string, CustomDetector> = {}
  for (const [name, text] of Object.entries(policyTexts)) {
    const loaded = loadPolicy(text)
    if (!loaded.ok) throw new Error(`The ${name} policy cannot be read: ${loaded.problems.join('; ')}`)
    for (const [category, detector] of Object.entries(loaded.policy.custom_detectors ?? {})) {
      if (Object.hasOwn(union, category) && JSON.stringify(union[category]) !== JSON.stringify(detector)) {
        throw new Error(`The policies define the custom detector ${category} differently.`)
      }
      union[category] = detector
    }
  }
  return union
}

const MODEL_SETTINGS = ['AZURE_OPENAI_ENDPOINT', 'AZURE_OPENAI_DEPLOYMENT', 'AZURE_OPENAI_API_VERSION'] as const

// Some but not all of them is a mistake, and quietly using the fake would let
// a demo record fake-model.invalid while the presenter believes it is Azure.
// The errors name settings, never their values.
export function modelFrom(env: Record<string, string | undefined>): ModelClient {
  const missing = MODEL_SETTINGS.filter((name) => !env[name])
  if (missing.length === MODEL_SETTINGS.length) return createFakeModelClient()
  if (missing.length > 0) {
    throw new Error(`Set all of ${MODEL_SETTINGS.join(', ')}, or none for the fake model. Missing: ${missing.join(', ')}.`)
  }
  if (!URL.canParse(env.AZURE_OPENAI_ENDPOINT ?? '')) throw new Error('AZURE_OPENAI_ENDPOINT is not a URL.')
  return createAzureOpenAIClient(
    {
      endpoint: env.AZURE_OPENAI_ENDPOINT ?? '',
      deployment: env.AZURE_OPENAI_DEPLOYMENT ?? '',
      apiVersion: env.AZURE_OPENAI_API_VERSION ?? '',
    },
    // Kills an `az` that hangs; the client's own deadline answers the page.
    new AzureCliCredential({ processTimeoutInMs: MODEL_TIMEOUT_MS }),
  )
}

// A value nobody planned for stops the server at start rather than quietly
// auditing against settings nobody chose.
function settingsFrom(name: string | undefined): SettingsSource {
  if (name === undefined || name === '' || name === 'observed') return fixedSettings(OBSERVED_SETTINGS)
  if (name === 'unreadable') return fixedSettings(UNREADABLE_SETTINGS)
  throw new Error(`AZURE_SETTINGS must be observed or unreadable, not ${name}.`)
}
