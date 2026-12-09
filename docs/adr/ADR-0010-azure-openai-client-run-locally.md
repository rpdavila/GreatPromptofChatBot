# ADR-0010: The gateway's Azure OpenAI client, run from a laptop, signs in with az login and has no key

- **Status:** accepted
- **Date:** 2026-12-09
- **Decided by:** alexap120, in an interview with Claude Code

## Context

Until now every chat went to the fake model (`src/gateway/model-client.ts`).
ADR-0004 decided that the gateway reaches Azure OpenAI through one narrow
interface with a real client and a fake, with no keys anywhere, signing in as
the gateway's user-assigned managed identity on App Service. The App Service
process is not written. The demo on 2026-12-09 runs from a laptop with
`npm run dev`.

The owner made the real call by hand from that laptop on 2026-12-09:
endpoint `https://shop-ai.openai.azure.com`, deployment `chat`, API version
`2024-10-21`, signed in with `az login` as an account holding Cognitive
Services OpenAI User on the resource, the token for
`https://cognitiveservices.azure.com`, and `max_completion_tokens`. An API key
was considered first and turned down: ADR-0004 rules out keys, and the call
works without one.

## Decision

1. **The real client is chosen by three settings, all or none.**
   `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_DEPLOYMENT` and
   `AZURE_OPENAI_API_VERSION`. All three set: the real client. None set (or all
   empty): the fake model, as before. Some set: the server refuses to start and
   names the missing ones, never a value. None of them is a secret.
2. **They are read from the untracked `.env` as well as the shell.**
   `vite.config.ts` passes Vite's `loadEnv(mode, cwd, '')` to the server, in
   which a value from the shell wins over `.env`. Only server code sees them;
   the page gets only `VITE_`-prefixed names.
3. **Signed in with `AzureCliCredential`**, as whoever ran `az login`, for the
   scope `https://cognitiveservices.azure.com/.default`, the audience in the
   2024-10-21 chat completions reference. No key exists. This is the laptop
   run only: on App Service the gateway signs in as its managed identity
   (ADR-0004), in the pull request that writes that process.
4. **One request per message**: the chat completions call for the deployment,
   the message as a single user turn, `max_completion_tokens: 25000`. The cap
   covers the model's reasoning as well as its answer, and Microsoft advises at
   least 25,000 for reasoning models, or the answer can come back empty.
5. **One 30-second deadline per message, signing in included.**
   `AzureCliCredential` runs `az account get-access-token` for every token and
   has no time limit of its own (`@azure/identity` 4.14.1 source); the
   credential is also given `processTimeoutInMs`, so a hung `az` is stopped.
6. **A filtered message has its own answer.** A 400 with the code
   `content_filter` (the prompt) or a 200 with `finish_reason`
   `content_filter` (the reply) gives `bad_request`, "The AI model declined to
   answer this message.", since sending it again would be declined again.
   Every other failure keeps `upstream_unavailable`, "The AI model did not
   answer. Try again, and tell the team if it keeps happening."
7. **A failure carries no text.** The client's errors name a status code or a
   cause, never the message, Azure's answer or the token, and the chat answers
   the page with a fixed sentence. The event is written before the call, as
   before, and its `destination` is the endpoint's host, which both sample
   policies approve.

## Consequences

- Each chat starts `az` once: no token cache. That costs the time `az` takes,
  on every message.
- The browser tests set the three settings empty, so a developer's real `.env`
  never sends a test message to Azure. The unit tests use a local HTTP server
  in Azure's place; no test reaches Azure.
- Part D will read the deployment name too. `AZURE_OPENAI_DEPLOYMENT` is the
  name the two parts share.
- Not in this decision: conversation history (`/api/chat` carries one
  message), a system prompt, streaming, retries, the managed identity on App
  Service.

## Verification

Read on 2026-12-09 by the `researcher` agent: the 2024-10-21 `inference.json`
in Azure/azure-rest-api-specs at commit 69fd7074 (path, query, request and
response shapes, `max_completion_tokens`); Microsoft Learn's Azure OpenAI REST
reference (Bearer header, the `cognitiveservices.azure.com` scope), its
reasoning models page (the cap covers reasoning tokens; reserve at least
25,000), and its content filter page (400 `content_filter`, empty content with
`finish_reason` `content_filter`); and `node_modules/@azure/identity` 4.14.1
(`AzureCliCredential` runs `az` per token, caches nothing, no default timeout).
