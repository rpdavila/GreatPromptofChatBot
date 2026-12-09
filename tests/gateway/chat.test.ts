import { describe, expect, it, vi } from 'vitest'
import { createChat, type ChatDependencies } from '../../src/gateway/chat'
import { createDetector } from '../../src/gateway/detectors'
import { createFakeModelClient, ModelDeclined } from '../../src/gateway/model-client'
import type { Event } from '../../src/shared/event'
import { isUtcTimestamp } from '../../src/shared/time'

function setup(overrides: Partial<ChatDependencies> = {}) {
  const written: Event[] = []
  const model = createFakeModelClient()
  const send = vi.spyOn(model, 'send')
  const chat = createChat({
    detect: createDetector({ customer_no: { pattern: 'KD-\\d{6}' } }),
    events: { append: (event) => Promise.resolve(void written.push(event)) },
    model,
    staffId: 'staff-dev',
    ...overrides,
  })
  return { chat, written, send }
}

describe('the chat endpoint of part B', () => {
  it('writes one event with what was found, and no part of the text', async () => {
    const { chat, written } = setup()
    const message = 'Customer KD-123456 pays from DE89370400440532013000'
    await chat({ message })

    expect(written).toHaveLength(1)
    const [event] = written
    expect(event).toStrictEqual({
      schema_version: 1,
      request_id: event.request_id,
      time: event.time,
      user: 'staff-dev',
      destination: 'fake-model.invalid',
      categories: ['iban', 'customer_no'],
      counts: { iban: 1, customer_no: 1 },
    })
    expect(isUtcTimestamp(event.time)).toBe(true)
    expect(JSON.stringify(event)).not.toContain('KD-123456')
    expect(JSON.stringify(event)).not.toContain('Customer')
  })

  it('writes an event for a message with no findings too', async () => {
    const { chat, written } = setup()
    await chat({ message: 'Hello' })
    expect(written.map((event) => event.categories)).toStrictEqual([[]])
  })

  it('gives each event its own request ID', async () => {
    const { chat, written } = setup()
    await chat({ message: 'one' })
    await chat({ message: 'two' })
    expect(written[0].request_id).not.toBe(written[1].request_id)
  })

  it('forwards the message unchanged and answers with the model reply', async () => {
    const { chat, send } = setup()
    const message = 'Please translate: Gehalt KD-123456'
    const response = await chat({ message })
    expect(send).toHaveBeenCalledWith(message)
    expect(response).toStrictEqual({ ok: true, reply: await createFakeModelClient().send(message) })
  })

  it.each(['', '   \n'])('refuses an empty message, writing and sending nothing', async (message) => {
    const { chat, written, send } = setup()
    expect(await chat({ message })).toStrictEqual({ ok: false, code: 'bad_request', message: 'Type a message before sending it.' })
    expect(written).toHaveLength(0)
    expect(send).not.toHaveBeenCalled()
  })

  it('sends nothing when the event cannot be written', async () => {
    const { chat, send } = setup({ events: { append: () => Promise.reject(new Error('EACCES: /secret/events.jsonl')) } })
    expect(await chat({ message: 'Hello' })).toStrictEqual({
      ok: false,
      code: 'upstream_unavailable',
      message: 'Your message was not sent: the event log could not be written. Tell the team.',
    })
    expect(send).not.toHaveBeenCalled()
  })

  it('answers upstream_unavailable when the model does not answer, without repeating the error', async () => {
    const model = { destination: 'fake-model.invalid', send: () => Promise.reject(new Error('https://secret.example/key=1')) }
    const { chat, written } = setup({ model })
    expect(await chat({ message: 'Hello' })).toStrictEqual({
      ok: false,
      code: 'upstream_unavailable',
      message: 'The AI model did not answer. Try again, and tell the team if it keeps happening.',
    })
    // The event was written before forwarding: the request did pass through.
    expect(written).toHaveLength(1)
  })

  // Sending it again would be declined again, so it does not say "try again".
  it('says the model declined a message its content filter refused, and keeps the event', async () => {
    const model = { destination: 'shop-ai.openai.azure.com', send: () => Promise.reject(new ModelDeclined()) }
    const { chat, written } = setup({ model })
    expect(await chat({ message: 'Hello' })).toStrictEqual({
      ok: false,
      code: 'bad_request',
      message: 'The AI model declined to answer this message.',
    })
    expect(written.map((event) => event.destination)).toStrictEqual(['shop-ai.openai.azure.com'])
  })
})
