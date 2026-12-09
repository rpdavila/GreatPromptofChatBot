import { useEffect, useRef, useState } from 'react'
import type { Gateway, PolicyName } from '../shared/api'
import type { Report } from '../shared/report'
import { callGateway } from './gateway-call'
import { askedPeriodOf } from './report-summary'
import type { AuditedReport } from './report-summary'
import { ReportView } from './ReportView'

const POLICIES: { name: PolicyName; label: string }[] = [
  { name: 'strict', label: 'Strict' },
  { name: 'relaxed', label: 'Relaxed' },
]

// The events in samples/events.example.jsonl fall inside this. Both days are
// included: the period sent is 2026-11-01T00:00:00Z to 2026-12-03T00:00:00Z,
// the period of the example reports.
const DEFAULT_FROM = '2026-11-01'
const DEFAULT_TO = '2026-12-02'

// The To day is included, and a period's end is not (the report builder keeps
// events before it), so the end sent is the midnight after the To day. The
// last To day with a four-digit day after it: from 9999-12-31 on, toISOString
// writes a six-digit year the gateway refuses, and past it throws.
const LAST_TO = '9999-12-30'
function endAfter(day: string): string {
  return `${new Date(Date.parse(`${day}T00:00:00Z`) + 24 * 60 * 60 * 1000).toISOString().slice(0, 10)}T00:00:00Z`
}

// The auditor's page, at its own address: staff are given the assistant, which
// has no way here (docs/adr/ADR-0009). Hidden, not locked: anyone who types
// the address gets this page, and /api/audit has no access control yet.
export function AuditorPage({ gateway }: { gateway: Gateway }) {
  const [policy, setPolicy] = useState<PolicyName>('strict')
  const [from, setFrom] = useState(DEFAULT_FROM)
  const [to, setTo] = useState(DEFAULT_TO)
  const [running, setRunning] = useState(false)
  // The policy and period sent go with the report they produced. A Report
  // names no policy, and the form may have changed since the run.
  // runAt is the browser's clock when the report arrived, the only time the
  // page knows: a Report carries no time of its own.
  const [result, setResult] = useState<{
    report: Report
    asked: AuditedReport['period']
    policy: PolicyName
    runAt: Date
  } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const reportHeading = useRef<HTMLHeadingElement>(null)

  // Each run makes a new result, so each new report takes the focus: a screen
  // reader reads its heading and the reader starts there.
  useEffect(() => {
    if (result !== null) reportHeading.current?.focus()
  }, [result])

  async function run(event: React.FormEvent) {
    event.preventDefault()
    setRunning(true)
    setError(null)
    const asked = { from: `${from}T00:00:00Z`, to: endAfter(to) }
    const response = await callGateway(() => gateway.audit({ policy, ...asked }))
    setRunning(false)
    if (response.ok) {
      setResult({ report: response.report, asked, policy, runAt: new Date() })
      return
    }
    // The old report goes with the failed run: leaving it on screen next to an
    // error invites reading it as the answer to what was just asked.
    setResult(null)
    setError(response.message)
  }

  const periodNote = result?.report.status === 'audited' ? askedPeriodOf(result.report, result.asked) : null

  return (
    <main className="shell">
      <header className="topbar">
        <h1>Data-Flow Auditor</h1>
        {/* Only the company a report names: before a run the page knows none. */}
        {result?.report.status === 'audited' && <p className="topbar-company">{result.report.company}</p>}
      </header>
      <section className="panel">
        <form className="audit-form" onSubmit={run}>
          <label>
            From (UTC)
            <input type="date" required max={to} value={from} onChange={(event) => setFrom(event.target.value)} />
          </label>
          <label>
            To (UTC)
            <input type="date" required min={from} max={LAST_TO} value={to} onChange={(event) => setTo(event.target.value)} />
          </label>
          <label>
            Policy
            <select value={policy} onChange={(event) => setPolicy(event.target.value as PolicyName)}>
              {POLICIES.map((choice) => (
                <option key={choice.name} value={choice.name}>
                  {choice.label}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" disabled={running}>
            {running ? 'Running...' : 'Run the audit'}
          </button>
        </form>

        <p className="aside">
          Same events, same period. Change only the policy and run it again: the report changes and no
          code does.
        </p>

        {error !== null && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {result === null && error === null && (
          <p className="aside">The report appears here after you run the audit.</p>
        )}
        {result !== null && (
          <>
            {periodNote !== null && <p className="notice notice-period">{periodNote}</p>}
            <ReportView
              report={result.report}
              policy={POLICIES.find((choice) => choice.name === result.policy)?.label ?? result.policy}
              runAt={result.runAt}
              headingRef={reportHeading}
            />
          </>
        )}
      </section>
    </main>
  )
}
