import type { Report } from '../shared/report'
import { LEGAL_ASSESSMENT_NOTICE, UNSEEN_TRAFFIC_NOTICE } from '../shared/report'
import {
  countOf,
  findingsOf,
  findingTitle,
  PERIOD_SEPARATOR,
  periodOf,
  readableOf,
  runAtOf,
  warningsPointerOf,
} from './report-summary'

export function ReportView({
  report,
  policy,
  runAt,
  headingRef,
}: {
  report: Report
  policy: string
  runAt: Date
  headingRef: React.Ref<HTMLHeadingElement>
}) {
  // No audit happened, so there is no period, count or finding to show: only
  // what is wrong with the policy, all of it at once, and what to do about it.
  if (report.status === 'policy_invalid') {
    return (
      <article className="report" aria-label="Audit report">
        <header className="report-head">
          <h2 ref={headingRef} tabIndex={-1}>
            The policy could not be used
          </h2>
          <p className="report-policy">{policy} policy</p>
          <p className="report-count">
            No audit was run. Fix these problems in the policy file, then run the audit again.
          </p>
        </header>
        <ul className="policy-problems">
          {report.policy_problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      </article>
    )
  }

  const low = countOf(report, 'low')
  const pointer = warningsPointerOf(report)
  const notRun = report.checks_that_could_not_run

  return (
    <article className="report" aria-label="Audit report">
      <header className="report-head">
        <div className="report-title-row">
          <h2 ref={headingRef} tabIndex={-1}>
            AI Data-Flow Audit Report
          </h2>
          {/* The browser's own print dialog, which also saves a PDF; the print
              stylesheet leaves the report alone on the page. */}
          <button type="button" className="print-button" onClick={() => window.print()}>
            Print / Save as PDF
          </button>
        </div>
        <dl className="report-meta">
          <div>
            <dt>Company</dt>
            <dd className="report-company">{report.company}</dd>
          </div>
          <div>
            <dt>Policy</dt>
            <dd className="report-policy">{policy} policy</dd>
          </div>
          <div>
            <dt>Period (UTC)</dt>
            {/* A narrow column breaks the line at "to" and never inside a date:
                one unbroken line overflowed at 320px in CI's wider font. */}
            <dd className="report-period">
              {periodOf(report)
                .split(PERIOD_SEPARATOR)
                .map((day, index) => (
                  <span key={day}>
                    {index > 0 && PERIOD_SEPARATOR}
                    <span className="day">{day}</span>
                  </span>
                ))}
            </dd>
          </div>
          <div>
            <dt>Run at (UTC)</dt>
            <dd className="report-run-at">{runAtOf(runAt)}</dd>
          </div>
        </dl>
      </header>

      <dl className="summary-tiles" aria-label="Summary">
        <div className="tile">
          <dt>Requests examined</dt>
          <dd className="tile-value report-examined">{report.events_examined}</dd>
          <dd className="tile-note report-readable">{readableOf(report)}</dd>
        </div>
        <div className="tile">
          <dt>Deviations</dt>
          <dd className="tile-value report-deviations">{report.findings.length}</dd>
        </div>
        <div className="tile tile-high">
          <dt>High</dt>
          <dd className="tile-value report-high">{countOf(report, 'high')}</dd>
        </div>
        <div className="tile tile-medium">
          <dt>Medium</dt>
          <dd className="tile-value report-medium">{countOf(report, 'medium')}</dd>
        </div>
        {/* Only when there is one: a policy may rate a rule low (the relaxed
            sample does), and the tiles must still add up to the deviations. */}
        {low > 0 && (
          <div className="tile tile-low">
            <dt>Low</dt>
            <dd className="tile-value report-low">{low}</dd>
          </div>
        )}
      </dl>

      {/* The sentence names checks that could not run too, so a "0" tile is
          not read as "everything was checked and passed". */}
      <p className="report-count">{findingsOf(report)}</p>
      {pointer !== null && (
        <p className="notice notice-warning warnings-pointer">
          <strong>Warning:</strong> {pointer} <a href="#data-limitations">see Data limitations</a>.
        </p>
      )}

      {/* Every report carries it, findings or none, so a short report is not
          read as "we looked everywhere". */}
      <p className="notice notice-scope">{UNSEEN_TRAFFIC_NOTICE}</p>

      {/* Evidence for someone else to judge, not a verdict, so it is calm. */}
      {report.findings.length > 0 && <p className="notice notice-legal">{LEGAL_ASSESSMENT_NOTICE}</p>}

      {/* Every finding, already sorted high before medium before low by
          whoever built the report; the screen does not sort or select. */}
      {report.findings.length > 0 && (
        <table className="findings" aria-label="Findings">
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">Severity</th>
              <th scope="col">Finding</th>
              <th scope="col">What we saw</th>
              <th scope="col">Recommended</th>
            </tr>
          </thead>
          <tbody>
            {report.findings.map((finding, index) => (
              <tr key={`${finding.rule}-${finding.value}`} className="finding">
                <td className="finding-number" data-label="#">
                  {index + 1}
                </td>
                <td data-label="Severity">
                  <span className={`priority priority-${finding.priority}`}>{finding.priority}</span>
                </td>
                <td data-label="Finding">
                  <h3 className="finding-title">{findingTitle(finding)}</h3>
                  <code className="finding-rule">
                    {finding.rule}: {finding.value}
                  </code>
                </td>
                <td className="finding-seen" data-label="What we saw">
                  {finding.seen}
                </td>
                <td className="finding-recommended" data-label="Recommended">
                  {finding.recommendation}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <section className="data-limitations" id="data-limitations" aria-labelledby="data-limitations-heading">
        <h3 id="data-limitations-heading">Data limitations</h3>
        {report.warnings.length > 0 && (
          <ul className="report-warnings" aria-label="Warnings">
            {report.warnings.map((warning) => (
              <li key={warning} className="notice notice-warning">
                {/* A visible word, so a warning does not depend on colour or on
                    a screen reader announcing the list's label. */}
                <strong>Warning:</strong> {warning}
              </li>
            ))}
          </ul>
        )}
        {notRun.length > 0 && (
          <section className="could-not-run" aria-label="Checks that could not run">
            <h4>Checks that could not run</h4>
            <ul>
              {notRun.map((check) => (
                <li key={check.rule}>
                  <code>{check.rule}</code>: {check.reason}
                </li>
              ))}
            </ul>
          </section>
        )}
        <p className="limitations-scope">{UNSEEN_TRAFFIC_NOTICE}</p>
      </section>

      {/* Paper only: blank lines for whoever signs the printout. */}
      <div className="sign-off">
        <p>Reviewed by: ______________________________</p>
        <p>Date: ____________________</p>
        <p>Legal assessment: &#9744; completed</p>
      </div>
    </article>
  )
}
