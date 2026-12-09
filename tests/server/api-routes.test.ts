import { createServer } from 'node:http'
import { describe, expect, it } from 'vitest'
import { createStandInGateway } from '../../src/gateway/stand-in'
import { handleApi, MAX_BODY_BYTES } from '../../src/server/api-routes'
import type { Gateway } from '../../src/shared/api'

const standIn = createStandInGateway()
const PERIOD = { from: '2026-11-01T00:00:00Z', to: '2026-12-03T00:00:00Z' }

const JSON_TYPE = 'application/json'
async function* chunks(...parts: (string | Uint8Array)[]) {
  for (const part of parts) yield typeof part === 'string' ? Buffer.from(part) : part
}

const post = (path: string, body: unknown, gateway: Gateway = standIn) =>
  handleApi(gateway, 'POST', path, JSON_TYPE, chunks(typeof body === 'string' ? body : JSON.stringify(body)))

const untouched: Gateway = {
  chat: () => Promise.reject(new Error('reached the gateway')),
  audit: () => Promise.reject(new Error('reached the gateway')),
}

// A chat body of exactly `bytes` bytes.
const chatOfSize = (bytes: number) => JSON.stringify({ message: 'a'.repeat(bytes - '{"message":""}'.length) })

describe('handleApi', () => {
  it('leaves any other path to the page server', async () => {
    expect(await post('/', '')).toBeNull()
    expect(await post('/api/other', {})).toBeNull()
  })

  it('answers a chat message with 200 and the gateway reply', async () => {
    const reply = await post('/api/chat', { message: 'Hello' })
    expect(reply?.status).toBe(200)
    expect(reply?.body).toStrictEqual(await standIn.chat({ message: 'Hello' }))
  })

  it('answers an audit with 200 and the report', async () => {
    const reply = await post('/api/audit', { policy: 'strict', ...PERIOD })
    expect(reply).toStrictEqual({ status: 200, body: await standIn.audit({ policy: 'strict', ...PERIOD }) })
  })

  // docs/contract.md section 3: each error code has its own HTTP status.
  it.each([
    ['bad_request', 400],
    ['upstream_unavailable', 502],
    ['internal_error', 500],
  ] as const)('sends a gateway %s with status %i and the error body unchanged', async (code, status) => {
    const error = { ok: false as const, code, message: 'What to do.' }
    const failing: Gateway = { chat: () => Promise.resolve(error), audit: () => Promise.resolve(error) }
    expect(await post('/api/chat', { message: 'x' }, failing)).toStrictEqual({ status, body: error })
    expect(await post('/api/audit', { policy: 'strict', ...PERIOD }, failing)).toStrictEqual({ status, body: error })
  })

  it('passes the gateway refusal of an unknown policy through as a 400', async () => {
    const reply = await post('/api/audit', { policy: '__proto__', ...PERIOD })
    expect(reply).toStrictEqual({
      status: 400,
      body: { ok: false, code: 'bad_request', message: 'There is no policy called __proto__.' },
    })
  })

  it.each([
    ['a body that is not JSON', '/api/chat', 'nope'],
    ['a chat without a message', '/api/chat', {}],
    ['a message that is not text', '/api/chat', { message: 42 }],
    ['a chat body that is a list', '/api/chat', ['hi']],
    ['an audit without dates', '/api/audit', { policy: 'strict' }],
    ['an audit body that is null', '/api/audit', null],
  ])('refuses %s with 400 before it reaches the gateway', async (_name, path, body) => {
    const reply = await post(path, body, untouched)
    expect(reply?.status).toBe(400)
    expect(reply?.body).toMatchObject({ ok: false, code: 'bad_request' })
  })

  it('refuses any method but POST', async () => {
    const reply = await handleApi(standIn, 'GET', '/api/chat', JSON_TYPE, chunks())
    expect(reply?.status).toBe(400)
    expect(reply?.body).toMatchObject({ ok: false, code: 'bad_request' })
  })

  // A page on another site can send these three without the browser asking
  // first, so a chat from it would add an event to the log.
  it.each([
    ['text/plain', 'text/plain;charset=UTF-8'],
    ['a form', 'application/x-www-form-urlencoded'],
    ['multipart', 'multipart/form-data; boundary=x'],
    ['no content type', undefined],
  ])('refuses a body sent as %s, on both endpoints, before it reaches the gateway', async (_name, contentType) => {
    for (const [path, body] of [
      ['/api/chat', { message: 'x' }],
      ['/api/audit', { policy: 'strict', ...PERIOD }],
    ] as const) {
      const reply = await handleApi(untouched, 'POST', path, contentType, chunks(JSON.stringify(body)))
      expect(reply).toStrictEqual({
        status: 400,
        body: { ok: false, code: 'bad_request', message: 'Send the request body as application/json.' },
      })
    }
  })

  it('accepts application/json with a charset, in any case', async () => {
    const reply = await handleApi(standIn, 'POST', '/api/chat', 'Application/JSON; charset=utf-8', chunks('{"message":"Hello"}'))
    expect(reply?.status).toBe(200)
  })

  it('reads a body of exactly the limit, with a character split across two chunks', async () => {
    const body = Buffer.from(chatOfSize(MAX_BODY_BYTES - 1).replace('"a', '"é'))
    expect(body.byteLength).toBe(MAX_BODY_BYTES)
    const at = body.indexOf('é') + 1
    let received = ''
    const echo: Gateway = { ...untouched, chat: ({ message }) => ((received = message), Promise.resolve({ ok: true, reply: '' })) }
    const reply = await handleApi(echo, 'POST', '/api/chat', JSON_TYPE, chunks(body.subarray(0, at), body.subarray(at)))
    expect(reply?.status).toBe(200)
    expect(received.startsWith('é')).toBe(true)
  })

  it('refuses a body one byte over the limit with 400 before it reaches the gateway', async () => {
    const reply = await post('/api/chat', chatOfSize(MAX_BODY_BYTES + 1), untouched)
    expect(reply).toStrictEqual({
      status: 400,
      body: { ok: false, code: 'bad_request', message: 'The request is larger than 100 KiB.' },
    })
  })

  // Over a real connection. Cutting the read off lost the 400 to a reset
  // connection about one time in three at this size, so it is sent 20 times.
  it('answers a 200 KiB body over HTTP with the 400, every time', async () => {
    const server = createServer((request, response) => {
      void handleApi(untouched, request.method ?? '', request.url ?? '', request.headers['content-type'], request).then((reply) => {
        response.statusCode = reply?.status ?? 404
        response.end(JSON.stringify(reply?.body))
      })
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    try {
      const address = server.address()
      if (address === null || typeof address === 'string') throw new Error('no port')
      for (let i = 0; i < 20; i++) {
        const response = await fetch(`http://127.0.0.1:${address.port}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': JSON_TYPE },
          body: chatOfSize(200 * 1024),
        })
        expect(response.status).toBe(400)
        expect(await response.json()).toMatchObject({ code: 'bad_request' })
      }
    } finally {
      server.close()
    }
  })

  it('answers a gateway that throws with 500, without repeating what it threw', async () => {
    const secret = 'token endpoint http://169.254.169.254 refused'
    const throwing: Gateway = {
      chat: () => Promise.reject(new Error(secret)),
      audit: () => {
        throw new Error(secret)
      },
    }
    for (const reply of [
      await post('/api/chat', { message: 'x' }, throwing),
      await post('/api/audit', { policy: 'strict', ...PERIOD }, throwing),
    ]) {
      expect(reply?.status).toBe(500)
      expect(reply?.body).toMatchObject({ ok: false, code: 'internal_error' })
      expect(JSON.stringify(reply?.body)).not.toContain('169.254')
    }
  })
})
