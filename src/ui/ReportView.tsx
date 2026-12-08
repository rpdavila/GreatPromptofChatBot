import type { Report } from '../shared/report'
import { LEGAL_ASSESSMENT_NOTICE, UNSEEN_TRAFFIC_NOTICE } from '../shared/report'
import { examinedOf, findingsOf, periodOf } from './report-summary'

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
        <h2 ref={headingRef} tabIndex={-1}>
          {report.company}
        </h2>
        <p className="report-policy">{policy} policy</p>
        <p className="report-meta">
          {periodOf(report)} &middot; {examinedOf(report)}
        </p>
        <p className="report-count">{findingsOf(report)}</p>
      </header>

      {/* Directly under the headline, so a "No deviation found" over a period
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
