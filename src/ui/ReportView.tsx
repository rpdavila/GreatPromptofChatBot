import type { Report } from '../shared/report'
import { LEGAL_ASSESSMENT_NOTICE, UNSEEN_TRAFFIC_NOTICE } from '../shared/report'
import { examinedOf, findingsOf, periodOf } from './report-summary'

export function ReportView({ report }: { report: Report }) {
  return (
    <article className="report" aria-label="Audit report">
      <header className="report-head">
        <h3>{report.company}</h3>
        <p className="report-meta">
          {periodOf(report)} &middot; {examinedOf(report)}
        </p>
        <p className="report-count">{findingsOf(report)}</p>
      </header>

      {/* Every report carries it, findings or none, so a short report is not
          read as "we looked everywhere". */}
      <p className="notice notice-scope">{UNSEEN_TRAFFIC_NOTICE}</p>

      {report.findings.length > 0 && <p className="notice notice-legal">{LEGAL_ASSESSMENT_NOTICE}</p>}

      {/* Already sorted high before medium before low by whoever built the
          report; the screen does not sort it again. */}
      <ol className="findings">
        {report.findings.map((finding, index) => (
          <li key={`${finding.rule}-${finding.value}`} className="finding">
            <p className="finding-title">
              <span className={`priority priority-${finding.priority}`}>{finding.priority}</span>
              Finding {index + 1}: {finding.rule}
            </p>
            <dl>
              <dt>Rule, from the policy</dt>
              <dd>
                <code>
                  {finding.rule}: {finding.value}
                </code>
              </dd>
              <dt>Seen</dt>
              <dd>{finding.seen}</dd>
              <dt>Recommended</dt>
              <dd>{finding.recommendation}</dd>
            </dl>
          </li>
        ))}
      </ol>

      {report.checks_that_could_not_run.length > 0 && (
        <section className="could-not-run" aria-label="Checks that could not run">
          <h4>Checks that could not run</h4>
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
