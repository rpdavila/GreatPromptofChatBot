import { describe, expect, it } from 'vitest'
import { callGateway, NO_ANSWER } from '../../src/ui/gateway-call'

describe('a call to the gateway', () => {
  it('passes an answer through unchanged, an error answer included', async () => {
    const error = { ok: false as const, code: 'bad_request' as const, message: 'Type a message before sending it.' }
    expect(await callGateway(() => Promise.resolve({ ok: true, reply: 'hi' }))).toEqual({ ok: true, reply: 'hi' })
    expect(await callGateway(() => Promise.resolve(error))).toEqual(error)
  })

  it('turns a rejected call into an error the screen can show', async () => {
    expect(await callGateway(() => Promise.reject(new TypeError('Failed to fetch')))).toEqual(NO_ANSWER)
  })

  it('turns a call that throws before it returns into the same error', async () => {
    expect(await callGateway(() => { throw new Error('boom') })).toEqual(NO_ANSWER)
  })
})
