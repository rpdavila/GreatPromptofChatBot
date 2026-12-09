import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { createAzureOpenAIClient, ModelDeclined, type TokenSource } from '../../src/gateway/model-client'

// A local HTTP server in Azure OpenAI's place: no test reaches Azure
// (ADR-0004, ADR-0010). Each test says how it answers.
type Seen = { method?: string; url?: string; authorization?: string; contentType?: string; body: unknown }
type Answer = (request: IncomingMessage, response: ServerResponse) => void

const servers: ReturnType<typeof createServer>[] = []
afterEach(() => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections()
    server.close()
  }
})

async function fakeAzure(answer: Answer): Promise<{ endpoint: string; seen: Seen[] }> {
  const seen: Seen[] = []
  const server = createServer((request, response) => {
    let raw = ''
    request.on('data', (chunk: Buffer) => (raw += chunk.toString()))
    request.on('end', () => {
      seen.push({
        method: request.method,
        url: request.url,
        authorization: request.headers.authorization,
        contentType: request.headers['content-type'],
        body: JSON.parse(raw) as unknown,
      })
      answer(request, response)
    })
  })
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { endpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, seen }
}

const json = (status: number, body: unknown): Answer => (_request, response) => {
  response.writeHead(status, { 'Content-Type': 'application/json' })
  response.end(JSON.stringify(body))
}
const reply = (content: unknown, finishReason = 'stop') =>
  json(200, { choices: [{ index: 0, finish_reason: finishReason, message: { role: 'assistant', content } }] })

const TOKEN = 'test-token-not-real'
const credential: TokenSource = { getToken: () => Promise.resolve({ token: TOKEN }) }
const client = (endpoint: string, source: TokenSource = credential, timeoutMs?: number) =>
  createAzureOpenAIClient({ endpoint, deployment: 'chat', apiVersion: '2024-10-21' }, source, timeoutMs)

// Text a failure must never carry: the message sent, Azure's answer, the token.
const MESSAGE = 'Please pay DE89 3704 0044 0532 0130 00'
const AZURE_SAYS = 'Secret detail from Azure'
async function failure(promise: Promise<unknown>): Promise<Error> {
  const error = await promise.then(
    () => null,
    (thrown: unknown) => thrown,
  )
  expect(error).toBeInstanceOf(Error)
  const text = `${(error as Error).message} ${String((error as Error).cause ?? '')}`
  for (const secret of [MESSAGE, 'DE89', AZURE_SAYS, TOKEN]) expect(text).not.toContain(secret)
  return error as Error
}

describe('the Azure OpenAI model client', () => {
  it('sends the message as one user turn to the deployment, signed in, and returns the reply', async () => {
    const azure = await fakeAzure(reply('Hello from the model'))
    expect(await client(azure.endpoint).send(MESSAGE)).toBe('Hello from the model')
    expect(azure.seen).toStrictEqual([
      {
        method: 'POST',
        url: '/openai/deployments/chat/chat/completions?api-version=2024-10-21',
        authorization: `Bearer ${TOKEN}`,
        contentType: 'application/json',
        body: { messages: [{ role: 'user', content: MESSAGE }], max_completion_tokens: 25000 },
      },
    ])
  })

  it('asks for a token for Azure OpenAI, once per message', async () => {
    const scopes: string[] = []
    const azure = await fakeAzure(reply('ok'))
    const model = client(azure.endpoint, { getToken: (scope) => (scopes.push(scope), Promise.resolve({ token: TOKEN })) })
    await model.send('one')
    await model.send('two')
    expect(scopes).toStrictEqual(['https://cognitiveservices.azure.com/.default', 'https://cognitiveservices.azure.com/.default'])
  })

  it('accepts the endpoint with a trailing slash', async () => {
    const azure = await fakeAzure(reply('ok'))
    await client(`${azure.endpoint}/`).send('x')
    expect(azure.seen[0].url).toBe('/openai/deployments/chat/chat/completions?api-version=2024-10-21')
  })

  // The event's destination is where the text went, so an audit is true.
  it('names the endpoint host as its destination', () => {
    expect(client('https://shop-ai.openai.azure.com').destination).toBe('shop-ai.openai.azure.com')
    expect(client('https://shop-ai.openai.azure.com/').destination).toBe('shop-ai.openai.azure.com')
  })

  it.each([401, 403, 404, 429, 500])('fails on a %i, without repeating what Azure said', async (status) => {
    const azure = await fakeAzure(json(status, { error: { code: 'Whatever', message: AZURE_SAYS } }))
    const error = await failure(client(azure.endpoint).send(MESSAGE))
    expect(error).not.toBeInstanceOf(ModelDeclined)
  })

  it('declines when the content filter refuses the prompt (400 content_filter)', async () => {
    const azure = await fakeAzure(
      json(400, { error: { message: AZURE_SAYS, type: null, param: 'prompt', code: 'content_filter', status: 400 } }),
    )
    expect(await failure(client(azure.endpoint).send(MESSAGE))).toBeInstanceOf(ModelDeclined)
  })

  it('fails, and does not decline, on any other 400', async () => {
    const azure = await fakeAzure(json(400, { error: { code: 'BadRequest', message: AZURE_SAYS } }))
    expect(await failure(client(azure.endpoint).send(MESSAGE))).not.toBeInstanceOf(ModelDeclined)
  })

  it('declines when the content filter withholds the reply (finish_reason content_filter)', async () => {
    const azure = await fakeAzure(reply(null, 'content_filter'))
    expect(await failure(client(azure.endpoint).send(MESSAGE))).toBeInstanceOf(ModelDeclined)
  })

  it.each([
    ['an empty reply', reply('')],
    ['a reply of spaces', reply('  ')],
    ['no content, as when the reasoning used every token', reply(null, 'length')],
    ['no choices', json(200, { choices: [] })],
    ['an answer that is not JSON', ((_request, response) => response.end('<html>Bad Gateway</html>')) as Answer],
  ])('fails on %s', async (_name, answer) => {
    const azure = await fakeAzure(answer)
    expect(await failure(client(azure.endpoint).send(MESSAGE))).not.toBeInstanceOf(ModelDeclined)
  })

  it('gives up on a model that never answers once the deadline passes', async () => {
    const azure = await fakeAzure(() => undefined)
    const started = Date.now()
    await failure(client(azure.endpoint, credential, 200).send(MESSAGE))
    expect(Date.now() - started).toBeLessThan(2000)
  })

  it('counts signing in against the same deadline', async () => {
    const azure = await fakeAzure(reply('never reached'))
    const hanging: TokenSource = { getToken: () => new Promise(() => undefined) }
    const started = Date.now()
    await failure(client(azure.endpoint, hanging, 200).send(MESSAGE))
    expect(Date.now() - started).toBeLessThan(2000)
    expect(azure.seen).toHaveLength(0)
  })

  it('fails, sending nothing, when signing in fails or gives no token', async () => {
    const azure = await fakeAzure(reply('never reached'))
    await failure(client(azure.endpoint, { getToken: () => Promise.reject(new Error('az: not logged in')) }).send(MESSAGE))
    await failure(client(azure.endpoint, { getToken: () => Promise.resolve(null) }).send(MESSAGE))
    expect(azure.seen).toHaveLength(0)
  })
})
