import type { AuditRequest, AuditResponse, ChatRequest, ChatResponse, Gateway } from '../shared/api'

// The Gateway the page holds: each call is a POST to the endpoint of the same
// name (docs/contract.md section 3), and the answer is the JSON body, error or
// not, since both endpoints answer a failure with the ApiError shape. A body
// that is not JSON - a proxy's error page, a dropped connection - rejects, and
// callGateway turns that into "The gateway did not answer".
async function post<T>(path: string, request: unknown): Promise<T> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  })
  return (await response.json()) as T
}

export function createHttpGateway(): Gateway {
  return {
    chat: (request: ChatRequest) => post<ChatResponse>('/api/chat', request),
    audit: (request: AuditRequest) => post<AuditResponse>('/api/audit', request),
  }
}
