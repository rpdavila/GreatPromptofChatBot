import { randomUUID } from 'node:crypto'
import type { ChatRequest, ChatResponse, Gateway } from '../shared/api'
import type { Event } from '../shared/event'
import type { Detect } from './detectors'
import type { EventStore } from './event-store'
import { ModelDeclined, type ModelClient } from './model-client'

export type ChatDependencies = {
  detect: Detect
  // The chat only adds to the log.
  events: Pick<EventStore, 'append'>
  model: ModelClient
  // The staff ID the event records (docs/contract.md section 4, decision 3).
  staffId: string
}

// One request: look for data types, write one event, then forward the message
// unchanged (docs/project-brief.md). The event is written first, and a failed
// write stops the request, so no message leaves without a record. The text is
// never stored: the event has no field for it (docs/formats.md, rule 1).
export function createChat(dependencies: ChatDependencies): Gateway['chat'] {
  return async (request: ChatRequest): Promise<ChatResponse> => {
    if (request.message.trim() === '') {
      return { ok: false, code: 'bad_request', message: 'Type a message before sending it.' }
    }

    const { categories, counts } = dependencies.detect(request.message)
    const event: Event = {
      schema_version: 1,
      request_id: randomUUID(),
      time: new Date().toISOString(),
      user: dependencies.staffId,
      destination: dependencies.model.destination,
      categories,
      counts,
    }

    // What was thrown is not repeated: it can carry a path or a storage URL.
    try {
      await dependencies.events.append(event)
    } catch {
      return { ok: false, code: 'upstream_unavailable', message: 'Your message was not sent: the event log could not be written. Tell the team.' }
    }
    try {
      return { ok: true, reply: await dependencies.model.send(request.message) }
    } catch (error) {
      // Sending it again would be declined again, so it is not "try again".
      if (error instanceof ModelDeclined) {
        return { ok: false, code: 'bad_request', message: 'The AI model declined to answer this message.' }
      }
      return { ok: false, code: 'upstream_unavailable', message: 'The AI model did not answer. Try again, and tell the team if it keeps happening.' }
    }
  }
}
