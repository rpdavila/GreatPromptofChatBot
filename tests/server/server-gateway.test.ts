import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createServerGateway } from '../../src/server/server-gateway'

// Paths in the server gateway are relative to the directory the server starts
// in; vitest runs from the repository root, as npm run dev does.
const logIn = () => join(mkdtempSync(join(tmpdir(), 'server-gateway-')), 'events.jsonl')
const PERIOD = { from: '2026-11-01T00:00:00Z', to: '2026-12-03T00:00:00Z' }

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

  it('will not start with an AZURE_SETTINGS nobody planned for', () => {
    expect(() => createServerGateway({ EVENT_LOG_PATH: logIn(), AZURE_SETTINGS: 'azure' })).toThrow(
      'AZURE_SETTINGS must be observed or unreadable, not azure.',
    )
  })
})
