import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Report } from '../../src/shared/report'
import { ReportView } from '../../src/ui/ReportView'

// No browser test asks for a report with warnings, so the screen is rendered
// here directly.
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
  return renderToStaticMarkup(<ReportView report={report} policy="strict" runAt={new Date('2026-12-09T11:49:00Z')} headingRef={null} />)
}

describe('ReportView', () => {
  // A pointer next to the numbers, so a "No deviation found" is never read
  // alone, and the warnings themselves under Data limitations, after the
  // findings.
  it('points to the warnings next to the count and lists them all, in order, under Data limitations', () => {
    const html = render({ ...REPORT, warnings: ['First warning.', 'Second <warning>.'] })
    const headline = html.indexOf('No deviation found')
    const pointer = html.indexOf('2 warnings affect this result:')
    const scope = html.indexOf('notice-scope')
    const limitations = html.indexOf('id="data-limitations"')
    const first = html.indexOf('First warning.')
    const second = html.indexOf('Second &lt;warning&gt;.')
    expect(headline).toBeGreaterThan(-1)
    expect(pointer).toBeGreaterThan(headline)
    expect(scope).toBeGreaterThan(pointer)
    expect(limitations).toBeGreaterThan(scope)
    expect(first).toBeGreaterThan(limitations)
    expect(second).toBeGreaterThan(first)
    expect(html).toContain('href="#data-limitations"')
    expect(html).toContain('aria-label="Warnings"')
  })

  it('marks each warning with a visible word, not only its colour', () => {
    const html = render({ ...REPORT, warnings: ['First warning.', 'Second warning.'] })
    expect(html).toContain('<strong>Warning:</strong> First warning.')
    expect(html).toContain('<strong>Warning:</strong> Second warning.')
  })

  it('shows no warning list and no pointer when there is nothing to warn of', () => {
    const html = render(REPORT)
    expect(html).not.toContain('aria-label="Warnings"')
    expect(html).not.toContain('warnings-pointer')
  })

  it('shows the time it was run, and the scope statement again under Data limitations', () => {
    const html = render(REPORT)
    expect(html).toContain('2026-12-09 11:49 UTC')
    expect(html.indexOf('limitations-scope')).toBeGreaterThan(html.indexOf('id="data-limitations"'))
  })

  // The relaxed sample rates max_log_retention_days low.
  it('adds a Low tile only when a finding is rated low', () => {
    const finding = { rule: 'max_log_retention_days', value: '365', seen: 'seen', recommendation: 'do' } as const
    expect(render({ ...REPORT, findings: [{ ...finding, priority: 'medium' }] })).not.toContain('report-low')
    const html = render({ ...REPORT, findings: [{ ...finding, priority: 'low' }] })
    expect(html).toContain('<dt>Low</dt><dd class="tile-value report-low">1</dd>')
  })

  it('has no findings table when nothing was found', () => {
    expect(render(REPORT)).not.toContain('<table')
  })
})
