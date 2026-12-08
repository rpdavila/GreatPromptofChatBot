import type { Report } from './report'

// The two endpoints the gateway serves, described here so parts A, B and C can
// be built against the same shapes before any of them exists. ADR-0002 calls
// this the contract between the parts; docs/contract.md explains the choices.

// Which policy file the audit runs against. A closed set, not a file name: a
// name taken from the page and used to open a file is a path the caller
// chooses. Adding a third policy means changing this type, which is a change
// to the contract and gets its own pull request.
export type PolicyName = 'strict' | 'relaxed'

// Chat carries no staff ID. App Service injects the signed-in identity as
// request headers and "External requests aren't allowed to set these headers,
// so they're present only if App Service sets them"
// (https://learn.microsoft.com/azure/app-service/configure-authentication-user-identities,
// read 2026-12-07). The gateway reads the staff ID there, so a page cannot
// claim to be somebody else.
export type ChatRequest = { message: string }

// A time period, ISO 8601 in UTC with a trailing Z, as in the event log.
// `from` is included and `to` is not, so `from` must be before `to`.
export type AuditRequest = { policy: PolicyName; from: string; to: string }

export type ApiErrorCode =
  // The request itself is wrong: an unknown policy, a period that is not a
  // date or does not start before it ends, an empty message.
  | 'bad_request'
  // Something this app depends on did not answer: the model, Blob Storage.
  | 'upstream_unavailable'
  // A fault in this app.
  | 'internal_error'

// What an error looks like, for both endpoints. `message` is shown to a signed
// -in member of staff, so it says what to do, never what a stack trace says.
export type ApiError = { ok: false; code: ApiErrorCode; message: string }

export type ChatResponse = { ok: true; reply: string } | ApiError
export type AuditResponse = { ok: true; report: Report } | ApiError

// The seam. The front end holds one of these and never knows whether it is the
// stand-in, an HTTP client calling the real endpoints, or the gateway itself.
export type Gateway = {
  chat(request: ChatRequest): Promise<ChatResponse>
  audit(request: AuditRequest): Promise<AuditResponse>
}
