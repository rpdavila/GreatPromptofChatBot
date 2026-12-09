import type { Report } from '../shared/report'
import { LEGAL_ASSESSMENT_NOTICE, UNSEEN_TRAFFIC_NOTICE } from '../shared/report'
import { examinedOf, findingsOf, findingTitle, periodOf, severitiesOf } from './report-summary'

export function ReportView({
  report,
  policy,
  headingRef,
}: {
  report: Report
  policy: string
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
            <dd className="report-period">{periodOf(report)}</dd>
          </div>
          <div>
            <dt>Examined</dt>
            <dd className="report-examined">{examinedOf(report)}</dd>
          </div>
        </dl>
      </header>

      {/* Every report carries it, findings or none, so a short report is not
          read as "we looked everywhere". */}
      <p className="notice notice-scope">{UNSEEN_TRAFFIC_NOTICE}</p>

      {/* Evidence for someone else to judge, not a verdict, so it is calm. */}
      {report.findings.length > 0 && <p className="notice notice-legal">{LEGAL_ASSESSMENT_NOTICE}</p>}

      <div className="report-summary">
        <p className="report-count">{findingsOf(report)}</p>
        {report.findings.length > 0 && (
          <ul className="severity-counts" aria-label="Deviations by severity">
            {severitiesOf(report).map(({ priority, count }) => (
              <li key={priority} className={`priority priority-${priority}`}>
                {count} {priority}
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Directly under the count, so a "No deviation found" over a period
          with no readable events, or under an empty rule list, is never read
          as a clean result. */}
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

      {/* Every finding, already sorted high before medium before low by
          whoever built the report; the screen does not sort or select. */}
      <ol className="findings">
        {report.findings.map((finding) => (
          <li key={`${finding.rule}-${finding.value}`} className="finding">
            <div className="finding-head">
              <h3 className="finding-title">{findingTitle(finding)}</h3>
              <span className={`priority priority-${finding.priority}`}>{finding.priority}</span>
            </div>
            <p className="finding-rule">
              <code>
                {finding.rule}: {finding.value}
              </code>
            </p>
            <dl className="finding-body">
              <div>
                <dt>Seen</dt>
                <dd>{finding.seen}</dd>
              </div>
              <div>
                <dt>Recommended</dt>
                <dd>{finding.recommendation}</dd>
              </div>
            </dl>
          </li>
        ))}
      </ol>

      {report.checks_that_could_not_run.length > 0 && (
        <section className="could-not-run" aria-label="Checks that could not run">
          <h3>Checks that could not run</h3>
          <ul>
            {report.checks_that_could_not_run.map((check) => (
              <li key={check.rule}>
                <code>{check.rule}</code>: {check.reason}
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  )
}
