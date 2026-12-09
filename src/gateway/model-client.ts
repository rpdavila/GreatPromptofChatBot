// The AI model the gateway forwards a message to. The gateway holds one of
// these and never knows whether it is the fake below or Azure OpenAI
// (ADR-0004, ADR-0010). A model that does not answer throws; the gateway
// answers that as upstream_unavailable, or ModelDeclined as its own message.
export type ModelClient = {
  // The host a message is sent to, written into the event as `destination`
  // and judged by the approved_destinations check.
  destination: string
  send(message: string): Promise<string>
}

// Sends nothing anywhere. Its destination is under .invalid, a name reserved
// never to resolve (RFC 2606), so an event it caused never claims the text
// went to Azure, and an audit reports it as an unapproved destination.
export function createFakeModelClient(): ModelClient {
  return {
    destination: 'fake-model.invalid',
    send: (message) =>
      Promise.resolve(
        `This is the fake model: your message of ${message.length} characters was checked and recorded, and sent to no AI model.`,
      ),
  }
}

// A message the model would not answer: Azure's content filter refused the
// prompt or the reply. Trying again does not help, so the page says so.
export class ModelDeclined extends Error {}

export type AzureOpenAISettings = { endpoint: string; deployment: string; apiVersion: string }
// What the client needs of a credential from @azure/identity.
export type TokenSource = { getToken(scope: string): Promise<{ token: string } | null> }

// One deadline for the whole message, signing in included: AzureCliCredential
// runs `az` for every token and has no time limit of its own.
export const MODEL_TIMEOUT_MS = 30_000
// The audience in the 2024-10-21 chat completions reference (ADR-0010).
const SCOPE = 'https://cognitiveservices.azure.com/.default'
// Covers the model's reasoning as well as its answer; Microsoft advises at
// least 25,000 for reasoning models, or the answer can come back empty.
const MAX_COMPLETION_TOKENS = 25_000

// The deployment over the chat completions REST call (ADR-0010). Every
// failure throws an error that carries no text: not the message, not what
// Azure answered, not the token.
export function createAzureOpenAIClient(
  settings: AzureOpenAISettings,
  credential: TokenSource,
  timeoutMs: number = MODEL_TIMEOUT_MS,
): ModelClient {
  const base = settings.endpoint.replace(/\/+$/, '')
  const url = `${base}/openai/deployments/${encodeURIComponent(settings.deployment)}/chat/completions?api-version=${encodeURIComponent(settings.apiVersion)}`
  return {
    destination: new URL(settings.endpoint).hostname,
    send: async (message) => {
      const deadline = AbortSignal.timeout(timeoutMs)
      const token = await beforeDeadline(credential.getToken(SCOPE), deadline)
      if (!token) throw new Error('Signing in to Azure OpenAI gave no token.')
      const response = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [{ role: 'user', content: message }], max_completion_tokens: MAX_COMPLETION_TOKENS }),
        signal: deadline,
      })
      const body: unknown = await response.json().catch(() => null)
      if (!response.ok) {
        // A filtered prompt is a 400 with the code content_filter.
        if (response.status === 400 && field(field(body, 'error'), 'code') === 'content_filter') throw new ModelDeclined()
        throw new Error(`Azure OpenAI answered ${response.status}.`)
      }
      const choice = field(body, 'choices', 0)
      // A filtered reply is a 200 with no content and this finish_reason.
      if (field(choice, 'finish_reason') === 'content_filter') throw new ModelDeclined()
      const content = field(field(choice, 'message'), 'content')
      if (typeof content !== 'string' || content.trim() === '') throw new Error('Azure OpenAI answered with no reply.')
      return content
    },
  }
}

function beforeDeadline<T>(promise: Promise<T>, deadline: AbortSignal): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      deadline.addEventListener('abort', () => reject(new Error('Signing in to Azure OpenAI took too long.')), { once: true })
    }),
  ])
}

// One step into a parsed JSON value, or undefined when it is not there.
function field(value: unknown, ...path: (string | number)[]): unknown {
  let at = value
  for (const step of path) {
    if (typeof at !== 'object' || at === null) return undefined
    at = (at as Record<string | number, unknown>)[step]
  }
  return at
}
