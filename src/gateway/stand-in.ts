import type { AuditRequest, AuditResponse, ChatRequest, ChatResponse, Gateway, PolicyName } from '../shared/api'
import type { Report } from '../shared/report'
import relaxedExample from '../../samples/report.relaxed.example.json'
import strictExample from '../../samples/report.strict.example.json'

// A gateway that answers from the example files, so the front end can be built
// and shown before the real gateway and auditor exist (ADR-0002, Step 0). Part
// B replaces it with the real implementation behind the same `Gateway` type;
// nothing in the front end changes when it does.
//
// The two casts are held by tests/shared/contract.test.ts, which checks each
// example file against the Report type field by field.
const REPORTS: Record<PolicyName, Report> = {
  strict: strictExample as Report,
  relaxed: relaxedExample as Report,
}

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

    // The period is ignored: each example file is one fixed report over the
    // events in samples/events.example.jsonl.
    audit(request: AuditRequest): Promise<AuditResponse> {
      return Promise.resolve({ ok: true, report: REPORTS[request.policy] })
    },
  }
}
