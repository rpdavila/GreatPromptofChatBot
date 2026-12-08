import { describe, expect, it } from 'vitest'
import { createStandInGateway } from '../../src/gateway/stand-in'
import { handleApi } from '../../src/server/api-routes'
import type { Gateway } from '../../src/shared/api'

const standIn = createStandInGateway()
const PERIOD = { from: '2026-11-01T00:00:00Z', to: '2026-12-03T00:00:00Z' }

const post = (path: string, body: unknown, gateway: Gateway = standIn) =>
  handleApi(gateway, 'POST', path, typeof body === 'string' ? body : JSON.stringify(body))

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
    const untouched: Gateway = {
      chat: () => Promise.reject(new Error('reached the gateway')),
      audit: () => Promise.reject(new Error('reached the gateway')),
    }
    const reply = await post(path, body, untouched)
    expect(reply?.status).toBe(400)
    expect(reply?.body).toMatchObject({ ok: false, code: 'bad_request' })
  })

  it('refuses any method but POST', async () => {
    const reply = await handleApi(standIn, 'GET', '/api/chat', '')
    expect(reply?.status).toBe(400)
    expect(reply?.body).toMatchObject({ ok: false, code: 'bad_request' })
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
