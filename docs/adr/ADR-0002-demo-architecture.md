# ADR-0002: The demo runs entirely on Azure

- **Status:** accepted
- **Date:** 2026-12-07
- **Decided by:** the repository owner, in a session with Claude Code

## Context

The team wants a working demo: a fictional business (Musterhandel GmbH, the
company in `samples/policy.*.yaml`) whose staff chat with a chatbot, with the
gateway and the auditor from `docs/project-brief.md` in between. The brief
describes the real setup as running in the company's own Azure subscription,
with the event log in Azure Blob Storage, and allows a local file for the demo.
The team has an Azure subscription. The repository today is a browser-only
Vite/React app.

## Decision

Everything runs on Azure, in the team's subscription:

1. **The web app and the gateway are hosted on Azure**, reachable by URL. One
   web app with two tabs: the chat, and the auditor, where the policy (strict
   or relaxed) is picked and the report is shown. The two tabs are superseded
   by `docs/adr/ADR-0009-assistant-and-auditor-pages.md`: two pages, and the
   auditor hidden from the staff's page.
2. **The gateway** receives each chat message, runs the detectors, writes one
   event, and forwards the message to the model.
3. **The model is a real Azure OpenAI deployment.**
4. **The event log is in Azure Blob Storage.** The gateway writes to it; the
   auditor reads it read-only.
5. **The Azure settings check reads the real deployment's settings**, not mock
   settings.

The demo then runs as: staff send clean and sensitive messages, the auditor
runs with the strict policy, then with the relaxed one over the same events,
and the report changes with no code change.

## Alternatives considered

- **Local server, local file, fake model.** The first version of this ADR,
  never merged. No cost and no keys, but it shows the brief's demo fallback
  rather than its real setup, and the Azure settings check would have had
  nothing real to read.
- **Auditor as a command-line tool.** Less visible to an audience than a tab
  next to the chat.

## Consequences

- **Real keys now exist, and the repository is public.** Every key and
  connection string lives in Azure's settings or Key Vault, never in a tracked
  file (`rules/secrets.md`, `docs/project-brief.md`); `.env.example` holds names
  only.
- **Every chat message costs money**, and the app has a public URL. A stranger
  who finds it can run up the bill unless access is restricted.
- **Message text now leaves the gateway**, to Azure OpenAI. The gateway still
  stores none of it (`docs/formats.md` rule 1), and the demo uses fake data
  only, as the brief requires.
- **The deployment-type mapping becomes real work.** `docs/formats.md` says the
  labels `global`, `data_zone_eu` and `regional` are not yet mapped to what
  Azure returns; part D must verify that against Azure's documentation.
- The gateway's two endpoints (send a chat message, run an audit) are a
  contract between the parts, like `docs/formats.md` is for the files.

## Work split

Each part is its own module, so nobody edits another part's files. Owners as
agreed on 2026-12-07; a roster drifts, so treat the names as the starting
assignment, not a permanent one.

| Part | Owns | Owners |
|---|---|---|
| Step 0, first | The shared contract, described below. Everyone else builds against it, so it merges before the parts below. | rpdavila, e-Itohan |
| A: Front end | Chat tab, auditor tab with the strict or relaxed picker, report display | e-Itohan, rpdavila |
| B: Gateway | Chat endpoint, detectors (IBAN, card number, email, custom), writing events to Blob Storage, forwarding to Azure OpenAI | alexap120 |
| C: Auditor core | Policy loader, event reader with bad lines counted, `approved_destinations` and `never_send` checks, priority sort, report content | alexap120 |
| D: Azure settings | Reading the real deployment's settings, `allowed_deployment_types` and `max_log_retention_days` checks, the "could not run" case | ChikiCharlie, rpdavila |
| Azure setup | Creating the Azure resources and deploying the app | rpdavila, ChikiCharlie |

## Step 0: the shared contract

One pull request, no feature logic, merged before parts A to D start.

1. **`Event` and `Policy` as TypeScript types, transcribed, not redesigned.**
   `docs/formats.md` and the files in `samples/` already define them. They go
   in one shared file because B writes events and C reads them, and both read
   the policy.
2. **New shapes, written down with example files like `samples/`:** `Finding`
   (the rule by its exact field and value from the policy, its priority, what
   was seen, a recommendation), `CheckResult` (findings, or "could not run"
   with a reason), and the report (overview, findings sorted by priority,
   checks that could not run, the number of unreadable event lines).
3. **The two endpoints, described, not built:** chat (staff ID and message
   in, reply out, nothing about detection) and audit (policy and time period
   in, report out), each with what an error looks like. How they are built
   depends on the hosting choice, which is still open.
4. **The folder layout**, one folder per part plus one for the shared types.

Step 0 decides:

- the detailed shape of `Finding`, the seam between C and D and the front end;
- the one place the sentence "Technical deviation confirmed. Legal assessment
  required." (`docs/project-brief.md`) lives;
- how the chat request carries the staff ID, knowing a page that sends it
  lets anyone claim any ID;
- whether to include stand-in endpoints that return the example files, so
  the front end can be built before B and C are done.

It is approved by alexap120 or ChikiCharlie, who did not write it and build on
it. After it merges, a change to any of these shapes needs its own pull
request, as in `docs/formats.md` section 3.

## Not decided here

All five are answered by `docs/adr/ADR-0004-azure-demo-decisions.md`, which
supersedes this section. The list stays as written, so that what was open when
this was decided is still readable.

- Which Azure services host the app and the gateway, and in which region.
- How the app authenticates to Azure OpenAI and Blob Storage.
- How access to the public URL is restricted.
- Whether the demo gets a staging environment (`docs/DEPLOYMENT.md` rule 2).
- How tests run without calling the paid model.