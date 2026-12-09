import type { ApiError, ApiErrorCode, AuditRequest, ChatRequest, Gateway } from '../shared/api'

// The two endpoints of docs/contract.md section 3, as one function that takes
// a path and a raw body and returns a status and a JSON body. It knows no web
// framework, so the dev server (vite.config.ts) and the App Service process
// ADR-0004 describes serve exactly the same routes. Which Gateway answers is
// the caller's choice: src/server/server-gateway.ts builds the server's.

export type ApiReply = { status: number; body: unknown }

const STATUS: Record<ApiErrorCode, number> = {
  bad_request: 400,
  upstream_unavailable: 502,
  internal_error: 500,
}

function error(code: ApiErrorCode, message: string): ApiReply {
  const body: ApiError = { ok: false, code, message }
  return { status: STATUS[code], body }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// Only the shape is checked here: a field that is not a string never reaches
// the gateway. What the values mean - an empty message, an unknown policy - is
// the gateway's to judge, so that rule stays in one place.
function chatRequest(value: unknown): ChatRequest | null {
  if (!isObject(value) || typeof value.message !== 'string') return null
  return { message: value.message }
}

function auditRequest(value: unknown): AuditRequest | null {
  if (!isObject(value)) return null
  const { policy, from, to } = value
  if (typeof policy !== 'string' || typeof from !== 'string' || typeof to !== 'string') return null
  // Cast: PolicyName is not checked here. The gateway refuses a name it does
  // not know (docs/contract.md section 3), which keeps the list in one place.
  return { policy: policy as AuditRequest['policy'], from, to }
}

// null means the path is not an API route, so the caller serves it as a page.
export async function handleApi(gateway: Gateway, method: string, path: string, rawBody: string): Promise<ApiReply | null> {
  if (path !== '/api/chat' && path !== '/api/audit') return null
  if (method !== 'POST') return error('bad_request', `Send ${path} as a POST request.`)

  let parsed: unknown
  try {
    parsed = JSON.parse(rawBody)
  } catch {
    return error('bad_request', 'The request body is not JSON.')
  }

  try {
    if (path === '/api/chat') {
      const request = chatRequest(parsed)
      if (!request) return error('bad_request', 'A chat request needs a message.')
      const response = await gateway.chat(request)
      return { status: response.ok ? 200 : STATUS[response.code], body: response }
    }
    const request = auditRequest(parsed)
    if (!request) return error('bad_request', 'An audit request needs a policy, a from date and a to date.')
    const response = await gateway.audit(request)
    return { status: response.ok ? 200 : STATUS[response.code], body: response }
  } catch {
    // What was thrown is not repeated: it can carry a URL or a token endpoint
    // (docs/contract.md section 3, "What an error looks like").
    return error('internal_error', 'Something went wrong in the app. Try again, and tell the team if it keeps happening.')
  }
}
