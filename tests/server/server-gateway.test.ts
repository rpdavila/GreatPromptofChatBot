import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createServerGateway, customDetectorsOf, modelFrom } from '../../src/server/server-gateway'
import type { Event } from '../../src/shared/event'

// Paths in the server gateway are relative to the directory the server starts
// in; vitest runs from the repository root, as npm run dev does.
const logIn = () => join(mkdtempSync(join(tmpdir(), 'server-gateway-')), 'events.jsonl')
const PERIOD = { from: '2026-11-01T00:00:00Z', to: '2026-12-03T00:00:00Z' }
const AZURE_OPENAI = {
  AZURE_OPENAI_ENDPOINT: 'https://shop-ai.openai.azure.com',
  AZURE_OPENAI_DEPLOYMENT: 'chat',
  AZURE_OPENAI_API_VERSION: '2024-10-21',
}

describe('the gateway the server holds', () => {
  it('audits the seeded log against the observed settings when nothing is set', async () => {
    const response = await createServerGateway({ EVENT_LOG_PATH: logIn() }).audit({ policy: 'strict', ...PERIOD })
    expect(response.ok && response.report.status === 'audited' && response.report.checks_that_could_not_run).toStrictEqual([])
    expect(response.ok && response.report.status === 'audited' && response.report.events_examined).toBe(7)
  })

  it('judges the unreadable settings when AZURE_SETTINGS says so', async () => {
    const gateway = createServerGateway({ EVENT_LOG_PATH: logIn(), AZURE_SETTINGS: 'unreadable' })
    const response = await gateway.audit({ policy: 'strict', ...PERIOD })
    expect(response.ok && response.report.status === 'audited' && response.report.checks_that_could_not_run).toHaveLength(2)
  })

  it('records chat events under the dev staff ID, default staff-dev, and audits them', async () => {
    const path = logIn()
    await createServerGateway({ EVENT_LOG_PATH: path }).chat({ message: 'IBAN DE89370400440532013000' })
    await createServerGateway({ EVENT_LOG_PATH: path, DEV_STAFF_ID: 'staff-07' }).chat({ message: 'Hello' })
    const lines = readFileSync(path, 'utf8').trim().split('\n').slice(7).map((line) => JSON.parse(line) as Event)
    expect(lines.map((event) => [event.user, event.destination, event.categories])).toStrictEqual([
      ['staff-dev', 'fake-model.invalid', ['iban']],
      ['staff-07', 'fake-model.invalid', []],
    ])
  })

  it('refuses the fake staff ID when NODE_ENV is production, so it never starts on Azure', () => {
    expect(() => createServerGateway({ EVENT_LOG_PATH: logIn(), NODE_ENV: 'production' })).toThrow(
      'NODE_ENV is production, and nothing reads the real staff ID yet: the development-only fake (DEV_STAFF_ID, default staff-dev) is refused.',
    )
    expect(() => createServerGateway({ EVENT_LOG_PATH: logIn(), NODE_ENV: 'production', DEV_STAFF_ID: 'staff-01' })).toThrow()
  })

  // The event records where a chat goes; the client itself is tested against a
  // local server in tests/gateway/model-client.test.ts. Nothing here sends.
  it('chats with the fake model when no Azure OpenAI setting is set, or all are empty', async () => {
    for (const extra of [{}, { AZURE_OPENAI_ENDPOINT: '', AZURE_OPENAI_DEPLOYMENT: '', AZURE_OPENAI_API_VERSION: '' }]) {
      const path = logIn()
      const response = await createServerGateway({ EVENT_LOG_PATH: path, ...extra }).chat({ message: 'Hello' })
      expect(response).toMatchObject({ ok: true, reply: expect.stringContaining('This is the fake model') as unknown })
      const last = JSON.parse(readFileSync(path, 'utf8').trim().split('\n').at(-1) ?? '') as Event
      expect(last.destination).toBe('fake-model.invalid')
    }
  })

  // Only the choice: sending would run az and sign in to Azure for real.
  it('picks the Azure OpenAI client, named by the endpoint host, when all three settings are set', () => {
    expect(modelFrom(AZURE_OPENAI).destination).toBe('shop-ai.openai.azure.com')
  })

  it.each(['AZURE_OPENAI_ENDPOINT', 'AZURE_OPENAI_DEPLOYMENT', 'AZURE_OPENAI_API_VERSION'] as const)(
    'will not start with the Azure OpenAI settings but %s, and names it without any value',
    (left) => {
      const start = () => createServerGateway({ EVENT_LOG_PATH: logIn(), ...AZURE_OPENAI, [left]: '' })
      expect(start).toThrow(`Missing: ${left}.`)
      expect(start).not.toThrow(/shop-ai|chat,|2024-10-21/)
    },
  )

  it('will not start with an AZURE_OPENAI_ENDPOINT that is not a URL', () => {
    expect(() => createServerGateway({ EVENT_LOG_PATH: logIn(), ...AZURE_OPENAI, AZURE_OPENAI_ENDPOINT: 'shop-ai' })).toThrow(
      'AZURE_OPENAI_ENDPOINT is not a URL.',
    )
  })

  it('will not start with an AZURE_SETTINGS nobody planned for', () => {
    expect(() => createServerGateway({ EVENT_LOG_PATH: logIn(), AZURE_SETTINGS: 'azure' })).toThrow(
      'AZURE_SETTINGS must be observed or unreadable, not azure.',
    )
  })
})

describe('the custom detectors the chat runs', () => {
  const sample = (name: string) => readFileSync(`samples/${name}`, 'utf8')
  const strict = sample('policy.strict.yaml')
  const relaxed = sample('policy.relaxed.yaml')

  it('are every custom detector either policy defines', () => {
    const onlyStrict = strict.replace('custom_detectors:', 'custom_detectors:\n  project_code:\n    pattern: \'PRJ-\\d{4}\'')
    expect(Object.keys(customDetectorsOf({ strict: onlyStrict, relaxed })).sort()).toStrictEqual(['customer_no', 'hr_term', 'project_code'])
  })

  it('refuse a detector the two policies define differently', () => {
    const other = relaxed.replace("pattern: 'KD-\\d{6}'", "pattern: 'KD-\\d{8}'")
    expect(() => customDetectorsOf({ strict, relaxed: other })).toThrow('The policies define the custom detector customer_no differently.')
  })

  it('refuse a policy that cannot be read', () => {
    expect(() => customDetectorsOf({ strict: 'schema_version: 1', relaxed })).toThrow(/^The strict policy cannot be read: /)
  })
})
