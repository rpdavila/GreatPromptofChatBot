import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Report } from '../../src/shared/report'
import { ReportView } from '../../src/ui/ReportView'

// No stand-in path serves a report with warnings until the report builder
// exists, so the screen is rendered here directly.
const REPORT: Report = {
  status: 'audited',
  schema_version: 1,
  company: 'Musterhandel GmbH (fictional)',
  warnings: [],
  period: { from: '2026-11-01T00:00:00Z', to: '2026-12-03T00:00:00Z' },
  events_examined: 0,
  unreadable_events: { broken_json: 0, unsupported_version: 0, missing_or_wrong_field: 0, unexpected_field: 0 },
  checks_run: ['approved_destinations', 'never_send'],
  findings: [],
  checks_that_could_not_run: [],
}

function render(report: Report): string {
  return renderToStaticMarkup(<ReportView report={report} policy="strict" headingRef={null} />)
}

describe('ReportView', () => {
  it('shows every warning, in order, directly under the headline and before the scope notice', () => {
    const html = render({ ...REPORT, warnings: ['First warning.', 'Second <warning>.'] })
    const headline = html.indexOf('No deviation found')
    const first = html.indexOf('First warning.')
    const second = html.indexOf('Second &lt;warning&gt;.')
    const scope = html.indexOf('notice-scope')
    expect(headline).toBeGreaterThan(-1)
    expect(first).toBeGreaterThan(headline)
    expect(second).toBeGreaterThan(first)
    expect(scope).toBeGreaterThan(second)
    expect(html).toContain('aria-label="Warnings"')
  })

  it('marks each warning with a visible word, not only its colour', () => {
    const html = render({ ...REPORT, warnings: ['First warning.', 'Second warning.'] })
    expect(html).toContain('<strong>Warning:</strong> First warning.')
    expect(html).toContain('<strong>Warning:</strong> Second warning.')
  })

  it('shows no warning list when there is nothing to warn of', () => {
    expect(render(REPORT)).not.toContain('aria-label="Warnings"')
  })
})
