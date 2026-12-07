import { useState } from 'react'
import type { Gateway, PolicyName } from '../shared/api'
import type { Report } from '../shared/report'
import { ReportView } from './ReportView'

const POLICIES: { name: PolicyName; label: string; hint: string }[] = [
  { name: 'strict', label: 'Strict', hint: 'Five data types must never be sent; 90 days of log retention' },
  { name: 'relaxed', label: 'Relaxed', hint: 'Only bank and card data; 365 days of log retention' },
]

// The events in samples/events.example.jsonl fall inside this.
const DEFAULT_FROM = '2026-11-01'
const DEFAULT_TO = '2026-12-03'

export function AuditorTab({ gateway }: { gateway: Gateway }) {
  const [policy, setPolicy] = useState<PolicyName>('strict')
  const [from, setFrom] = useState(DEFAULT_FROM)
  const [to, setTo] = useState(DEFAULT_TO)
  const [running, setRunning] = useState(false)
  const [report, setReport] = useState<Report | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function run(event: React.FormEvent) {
    event.preventDefault()
    setRunning(true)
    setError(null)
    const response = await gateway.audit({ policy, from: `${from}T00:00:00Z`, to: `${to}T00:00:00Z` })
    setRunning(false)
    if (response.ok) {
      setReport(response.report)
      return
    }
    // The old report goes with the failed run: leaving it on screen next to an
    // error invites reading it as the answer to what was just asked.
    setReport(null)
    setError(response.message)
  }

  return (
    <section className="tab-panel">
      <form className="audit-form" onSubmit={run}>
        <fieldset>
          <legend>Policy</legend>
          {POLICIES.map((choice) => (
            <label key={choice.name} className="policy-choice">
              <input
                type="radio"
                name="policy"
                value={choice.name}
                checked={policy === choice.name}
                onChange={() => setPolicy(choice.name)}
              />
              <span className="policy-label">{choice.label}</span>
              <span className="policy-hint">{choice.hint}</span>
            </label>
          ))}
        </fieldset>

        <div className="period">
          <label>
            From
            <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
          </label>
          <label>
            To
            <input type="date" value={to} onChange={(event) => setTo(event.target.value)} />
          </label>
        </div>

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
      {report !== null && <ReportView report={report} />}
    </section>
  )
}
