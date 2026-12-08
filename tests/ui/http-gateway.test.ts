import { afterEach, describe, expect, it, vi } from 'vitest'
import { createHttpGateway } from '../../src/ui/http-gateway'

afterEach(() => {
  vi.unstubAllGlobals()
})

function answer(status: number, body: string) {
  const fetch = vi.fn(() => Promise.resolve(new Response(body, { status })))
  vi.stubGlobal('fetch', fetch)
  return fetch
}

describe('createHttpGateway', () => {
  it('POSTs a chat message as JSON to /api/chat and returns the reply', async () => {
    const fetch = answer(200, JSON.stringify({ ok: true, reply: 'Hi' }))
    expect(await createHttpGateway().chat({ message: 'Hello' })).toStrictEqual({ ok: true, reply: 'Hi' })
    expect(fetch).toHaveBeenCalledWith('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Hello' }),
    })
  })

  it('POSTs an audit to /api/audit', async () => {
    const fetch = answer(200, JSON.stringify({ ok: true, report: {} }))
    const request = { policy: 'strict' as const, from: '2026-11-01T00:00:00Z', to: '2026-12-03T00:00:00Z' }
    await createHttpGateway().audit(request)
    expect(fetch).toHaveBeenCalledWith('/api/audit', expect.objectContaining({ body: JSON.stringify(request) }))
  })

  // Both endpoints answer a failure with the ApiError body, so a 400 is an
  // answer to show, not a failure to swallow.
  it('returns an error body as the answer, whatever the status', async () => {
    const error = { ok: false, code: 'bad_request', message: 'Type a message before sending it.' }
    answer(400, JSON.stringify(error))
    expect(await createHttpGateway().chat({ message: ' ' })).toStrictEqual(error)
  })

  it('rejects an answer that is not JSON, such as a proxy error page', async () => {
    answer(502, '<html>Bad Gateway</html>')
    await expect(createHttpGateway().chat({ message: 'Hello' })).rejects.toThrow()
  })
})
