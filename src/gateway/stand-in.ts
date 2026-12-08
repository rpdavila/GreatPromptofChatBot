import type { AuditRequest, AuditResponse, ChatRequest, ChatResponse, Gateway, PolicyName } from '../shared/api'
import type { Report } from '../shared/report'
import couldNotRunExample from '../../samples/report.could-not-run.example.json'
import relaxedExample from '../../samples/report.relaxed.example.json'
import strictExample from '../../samples/report.strict.example.json'

// A gateway that answers from the example files, so the front end could be
// built and shown before the real gateway and auditor existed (ADR-0002, Step
// 0). Part B's audit has replaced its audit on the server
// (src/server/server-gateway.ts); its chat is still served until part B's
// chat exists, and its audit is kept only for tests (contract.test.ts,
// api-routes.test.ts).
//
// The three casts are held by tests/shared/contract.test.ts, which checks each
// example file against the Report type field by field.
const REPORTS: Record<PolicyName, Report> = {
  strict: strictExample as Report,
  relaxed: relaxedExample as Report,
}

// The third example comes from another event log, over its own period, and is
// answered for exactly that period. It has no findings, so it reads the same
// under either policy.
const COULD_NOT_RUN = couldNotRunExample as Extract<Report, { status: 'audited' }>

export function createStandInGateway(): Gateway {
  return {
    chat(request: ChatRequest): Promise<ChatResponse> {
      if (request.message.trim() === '') {
        return Promise.resolve({ ok: false, code: 'bad_request', message: 'Type a message before sending it.' })
      }
      return Promise.resolve({
        ok: true,
        reply: `No model is connected yet. Your message of ${request.message.length} characters reached the stand-in gateway and was sent nowhere.`,
      })
    },

    // Any other period is ignored: the strict and relaxed files are each one
    // fixed report over the events in samples/events.example.jsonl.
    //
    // PolicyName is gone at run time, and REPORTS is a plain object, so a name
    // this code did not choose reaches the index: "nope" answers undefined and
    // "__proto__" answers Object.prototype, both dressed as a report. The
    // contract already says an unknown policy is a bad_request
    // (docs/contract.md section 3), so it says that here too.
    audit(request: AuditRequest): Promise<AuditResponse> {
      // The name is echoed back so the caller can see what it asked for.
      // Whatever displays it escapes it (docs/contract.md section 3).
      if (!Object.hasOwn(REPORTS, request.policy)) {
        return Promise.resolve({ ok: false, code: 'bad_request', message: `There is no policy called ${request.policy}.` })
      }
      const { from, to } = COULD_NOT_RUN.period
      if (request.from === from && request.to === to) return Promise.resolve({ ok: true, report: COULD_NOT_RUN })
      return Promise.resolve({ ok: true, report: REPORTS[request.policy] })
    },
  }
}
