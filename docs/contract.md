# The shared contract

Status: version 1. This is Step 0 of `docs/adr/ADR-0002-demo-architecture.md`:
the shapes and the two endpoints that parts A to D build against, with no
feature logic of their own. `docs/formats.md` already defines the two files
that travel between machines; this file defines what travels between the parts
inside the app, and records the four questions ADR-0002 left for Step 0.

## 1. Folder layout

One folder per part, plus one for the shapes they share.

| Folder | Part | Holds |
|---|---|---|
| `src/shared/` | Step 0 | `event.ts`, `policy.ts`, `report.ts`, `api.ts`, `azure-settings.ts`, `time.ts`. The shapes, the lists their types are read off, one constant, and the one timestamp rule two parts apply. |
| `src/ui/` | A, front end | The assistant page staff are given (`/`), the auditor page with the policy picker and the report display (`/auditor`, ADR-0009). |
| `src/gateway/` | B | The chat endpoint, the detectors, writing events, forwarding to the model. Today: `chat.ts`, `detectors.ts`, `audit.ts`, and their seams: the event store and the settings source with local implementations, and the model client, Azure OpenAI or a fake (ADR-0010). |
| `src/auditor/` | C | Policy loader, event reader, the four checks, building the report. |
| `src/settings/` | D | Reading the Azure deployment and storage settings. |
| `src/server/` | no owner yet | The two endpoints over HTTP, `api-routes.ts`, for whichever `Gateway` the server holds, and `server-gateway.ts`, which builds that `Gateway` from the parts and the environment. |

A part reads `src/shared/` and its own folder. It does not reach into another
part's folder: that is what the `Gateway` type below is for.

## 2. The shapes

| Shape | Where | Example file |
|---|---|---|
| `Event` | `src/shared/event.ts` | `samples/events.example.jsonl` |
| `Policy` | `src/shared/policy.ts` | `samples/policy.strict.yaml`, `samples/policy.relaxed.yaml` |
| `Finding`, `CheckResult`, `Report` | `src/shared/report.ts` | `samples/report.strict.example.json`, `samples/report.relaxed.example.json`, `samples/report.could-not-run.example.json` |
| The endpoints | `src/shared/api.ts` | none; part B's audit gives the strict and relaxed example reports above from the example log and the observed fake Azure settings |
| `AzureSettings`, `DeploymentFact`, `RetentionFact`, `SettingRead` | `src/shared/azure-settings.ts` | none; part D reads them from Azure (`src/settings/azure-settings.ts`) |

`AzureSettings` is what part D returns and part C judges: the facts behind
`allowed_deployment_types` and `max_log_retention_days`, each one either read
or carrying the reason it could not be (ADR-0005, rule 1). It is here, and not
in part D's folder, because part C uses it too.

`Event` and `Policy` are transcriptions of `docs/formats.md`, not a redesign.
If the two disagree, `docs/formats.md` and `samples/` win.

The three example reports are the written-down report, and they are checked:
`tests/shared/contract.test.ts` reads each one, compares every finding against
the policy it names, and compares the event counts against what the real event
reader returns on the sample logs. The strict and relaxed files are the same
events under the two policies, which is the demo
`docs/project-brief.md` asks for: a different report with no code change.
The third file is the degraded case the brief insists on: lines that could not
be read, and checks that could not run. There is no policy name for "the day
the role assignment was wrong": it is a server started over
`samples/events.invalid.example.jsonl` with `AZURE_SETTINGS=unreadable`,
asked for 2026-12-01T00:00:00Z to 2026-12-02T00:00:00Z: on the form, From
and To both 2026-12-01. The browser tests start one on port 4174
(`playwright.config.ts`). Its reasons are the fake's own sentences; the example
file's are part D's, read when Azure answered 403.

A `Report` is one of two kinds, told apart by `status`. An `audited` report
is the one above; it names every check that ran in `checks_run`, with or
without findings, so between `checks_run` and `checks_that_could_not_run`
each rule appears once. Its `events_examined` counts the readable events
within the period. Its `unreadable_events` counts the unreadable lines per
reason, the same four reasons the event reader counts
(`src/auditor/event-reader.ts`), across the whole log it was given: a line
that could not be read has no time, so it cannot be placed in a period. Its
`warnings` are sentences shown at the top of the report, for what would
otherwise be misread as a clean result: a period with no readable events, or
an empty `never_send` or `approved_destinations` in the policy. The list is
empty when there is nothing to warn of. A `policy_invalid` report means no audit
ran: it carries only `policy_problems`, every problem the policy loader
found. The three example files are all `audited`.

`CheckResult` is what one of part C's checks returns before the report is
assembled from them. It does not appear in a `Report`: the report keeps the
findings in one sorted list and the could-not-run reasons in another.

## 3. The two endpoints

Both are POST, both take and return JSON, and both are served by the same
process that serves the front end (ADR-0004). A request without the
`Content-Type: application/json` header, or with a body over 100 KiB, gets
`bad_request` before it reaches the gateway (`src/server/api-routes.ts`).

### `POST /api/chat`

| | |
|---|---|
| Request | `ChatRequest`: `{ "message": "..." }` |
| Reply | `ChatResponse`: `{ "ok": true, "reply": "..." }` or an error |

It says nothing about detection. The gateway detects, writes the event and
forwards the message; the person chatting sees only the model's answer. The
request carries no staff ID: see decision 3.

### `POST /api/audit`

| | |
|---|---|
| Request | `AuditRequest`: `{ "policy": "strict", "from": "2026-11-01T00:00:00Z", "to": "2026-12-03T00:00:00Z" }` |
| Reply | `AuditResponse`: `{ "ok": true, "report": { ... } }` or an error |

`policy` is one of two names, not a file name, so the caller never chooses a
path. The period is ISO 8601 in UTC with a trailing Z, as in the event log.
`from` is included and `to` is not, so `from` must be before `to`: one day is
`2026-12-01T00:00:00Z` to `2026-12-02T00:00:00Z`.

### What an error looks like

Both endpoints answer a failure with the same body, `ApiError`:

```json
{ "ok": false, "code": "bad_request", "message": "Type a message before sending it." }
```

| `code` | HTTP status | When |
|---|---|---|
| `bad_request` | 400 | The request is wrong: an unknown policy, a period that is not a date or does not start before it ends, an empty message. |
| `upstream_unavailable` | 502 | Something this app depends on did not answer: the model, Blob Storage. |
| `internal_error` | 500 | A fault in this app. |

`message` is read by a signed-in member of staff, so it says what to do. It
never carries a stack trace, a URL with a key in it, or any part of a chat
message. It may repeat a short value the caller sent, such as an unknown policy
name, so whatever displays it escapes it: React does, a template that builds
HTML by hand does not.

## 4. The four questions Step 0 owed

ADR-0002 named four things Step 0 decides. Here they are, with the reason.

**1. The shape of `Finding`.** `rule`, `value`, `priority`, `seen`,
`recommendation`, which is line for line the finding in
`docs/project-brief.md`. `value` is the policy's own value for that field, a
list written as its entries in brackets and comma-separated whichever YAML
style the file used, so the company recognises the rule it wrote
(`docs/formats.md` section 2, last note). `never_send` fails one category at a
time, so its findings quote the one category at fault; the other rules quote
the whole value, because there the whole value is the rule.

**2. Where "Technical deviation confirmed. Legal assessment required." lives.**
One exported constant, `LEGAL_ASSESSMENT_NOTICE` in `src/shared/report.ts`. A
report does not carry the sentence in its JSON: that would put a copy in every
report and every example file. Whatever displays a report with findings
imports the constant and shows it once.

The brief requires a second sentence the same way: it says staff using their
own AI account in a browser cannot be seen, and that the report mentions it.
That is `UNSEEN_TRAFFIC_NOTICE`, in the same file, shown on every report
whether or not there are findings, because a short report must not read as
"nothing happened".

**3. How the chat request carries the staff ID.** It does not. App Service
built-in authentication injects the signed-in identity as request headers, and
Microsoft states that "External requests aren't allowed to set these headers,
so they're present only if App Service sets them"
([Work with user identities in Azure App Service authentication](https://learn.microsoft.com/azure/app-service/configure-authentication-user-identities),
read 2026-12-07). The gateway reads the staff ID from
`X-MS-CLIENT-PRINCIPAL-ID` there. A staff ID sent by the page would let anyone
claim any ID, which is the risk ADR-0002 named; a header the page cannot set
removes it rather than guarding against it.

`X-MS-CLIENT-PRINCIPAL-NAME` is deliberately not used: it is an email address
or user principal name, and the event log's `user` field is a staff ID such as
`staff-03` (`docs/formats.md` section 1). Mapping the principal ID to a staff
ID is part B's work.

**The condition this rests on.** The header is trustworthy only while the
gateway is reached through App Service with built-in authentication on.
Running the same gateway anywhere a request can arrive directly, such as a
local development server or a container, makes that header free text, and then
every event in the log carries whatever staff ID the sender typed. The event
log is the evidence the audit rests on, so part B treats an absent header as a
refusal, never as an anonymous user, and the demo is never shown from a host
that is reachable past App Service.

**4. Whether to include stand-in endpoints.** Yes:
`src/gateway/stand-in.ts` implements `Gateway` and answers from the example
report files. The front end holds a `Gateway` and cannot tell which
implementation it has, so part A is built and shown before parts B and C
exist, and part B replaces the stand-in without the front end changing. The
page holds `src/ui/http-gateway.ts`, which POSTs to the two endpoints;
`npm run dev` and `vite preview` answer them through
`src/server/api-routes.ts` (`vite.config.ts`), so the HTTP leg is already the
real one. Behind it, `src/server/server-gateway.ts` holds part B; the stand-in
is no longer served, and only two tests still use it. `vite preview` sets
`NODE_ENV` to production when it is unset, which refuses the development-only
staff ID, so it runs as `NODE_ENV=development npx vite preview`. This
is the same shape ADR-0004 chose for the model client: one narrow interface,
a real implementation and a fake, with the tests on the fake.

## 5. Changing this contract

Same rule as `docs/formats.md` section 3. A change gets its own pull request,
raises `schema_version` if it could break a reader, updates the example files
in the same pull request, and is told to the team when it merges.
