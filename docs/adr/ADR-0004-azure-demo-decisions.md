# ADR-0004: gpt-5.4-mini in Germany West Central, behind tenant sign-in, with two identities

- **Status:** accepted
- **Date:** 2026-12-07
- **Decided by:** the repository owner, in a session with Claude Code

## Context

`docs/adr/ADR-0002-demo-architecture.md` decided that the demo runs entirely on
Azure and then ended with five open questions under **Not decided here**. Nothing
could be built on top of it: part B could not authenticate, part D could not read
deployment settings, and nobody could create a resource without a region. This ADR
answers those five and supersedes that section. ADR-0002 is otherwise unchanged.

Every Azure fact below was read from Microsoft's documentation on 2026-12-07, not
recalled (`rules/facts-only.md`). The sources are named in Verification.

One fact changed the shape of the answer. Microsoft's model lifecycle policy
defines the **Deprecated** stage as: "No longer available to new customers - new
customers can't create deployments or access the model", decided per subscription
by whether that subscription has ever deployed the version. The retirement
schedule lists `gpt-4o-mini` version 2024-07-18, and `gpt-4.1-mini` and
`gpt-4.1-nano` version 2025-04-14, as Deprecated, and `o3-mini` and `o4-mini` as
retired on 2026-11-19. Those are version numbers, not retirement dates.
So the cheapest and most obvious small models are not available to a subscription
that has not used them before. Cost did not decide this; lifecycle did.

## Decision

### The model and the region

**`gpt-5.4-mini`, version `2026-03-17`, in `germanywestcentral`.**

It is GA until 2027-09-21, about nine months past the demo, and it is offered as
**both** `DataZoneStandard` and `GlobalStandard` in that region. Germany West
Central is an EU member nation, which is what makes the policy label
`data_zone_eu` true rather than decorative.

It is not the longest-lived option, as an earlier draft of this ADR claimed:
`gpt-5.4-nano` retires on the same day, and `gpt-5.6-terra` (2026-07-09) runs to
2028-01-11 and is offered both ways in `germanywestcentral`. `gpt-5.6-terra` was
not compared when this was decided. The decision stands because nine months is
adequate for a demo, not because nothing lives longer.

**One deployment, `GlobalStandard`.** `samples/policy.strict.yaml` allows
`[data_zone_eu, regional]` and `samples/policy.relaxed.yaml` adds `global`, so a
`GlobalStandard` deployment makes the strict policy report a deviation and the
relaxed policy not - that is the "report differs with no code change" demo from
`docs/project-brief.md`.

Both of the Azure-settings rules differ between the two files, not one:
`max_log_retention_days` is 90 strict and 365 relaxed, and it is read from the
storage account, so the retention chosen below decides that verdict too. The two
files differ in exactly two priorities, and both belong to those same
Azure-settings rules: `allowed_deployment_types` is high then medium,
`max_log_retention_days` medium then low. The event log decides one difference
only, `never_send`: five categories strict, two relaxed.

**Part D reads the deployment the gateway sends to**, named in the gateway's own
configuration, rather than listing the account's deployments and choosing one.
Reading a name somebody already wrote down is the smaller of the two, and it is
the one that stays correct if a second deployment ever appears: listing would
then have to choose, and choosing the compliant one would make the strict policy
report nothing, which is the opposite of what the demo exists to show. Part B
owns that configuration key, so part B and part D agree on its name before
either is built.

A second `DataZoneStandard` deployment would show the clean case live, and is
not created: the relaxed policy already shows a clean deployment-type verdict
over the same events, so the second deployment adds a resource for an outcome
the demo already has (`rules/less-is-more.md`). It is one portal action if
somebody wants it on the day.

### Hosting

> **The region in this section is superseded by
> `docs/adr/ADR-0007-app-service-in-west-europe.md`.** The App Service and its
> plan run in `westeurope`, because this subscription has an App Service
> instance quota of zero in `germanywestcentral`, for the free tier as well as
> for B1. Everything else below still holds, and every other resource is still
> in `germanywestcentral`. The sentences stay as written, so that what was
> decided here is still readable.
>
> **The sentence below that says every resource sits in `germanywestcentral`
> is the one to be careful with**, because it is the one somebody repeats from
> the floor. The gateway holds each message in memory before forwarding it, and
> that process now runs in the Netherlands. ADR-0007 records why that keeps the
> stricter reading of `data_zone_eu` true: `westeurope` is an EU member state
> and is on the list in `src/settings/azure-settings.ts` that part D uses for
> exactly this judgement.

**One Azure App Service, Linux, Node, in `germanywestcentral`.** A single
process serves the built Vite frontend and both gateway endpoints: one resource,
one URL, one deploy. The repository is already Node and Vite, and App Service
carries the sign-in described below without any application code.

**Every resource sits in `germanywestcentral`**: the App Service, the storage
account and the Azure OpenAI resource. The region was argued above for the model;
it is repeated here because this ADR exists so that nobody has to infer one. No
policy rule reads the location of the App Service or the storage account, so
nothing in a report depends on this; it is one decision made once rather than
three times.

### Identities: two, not one

Two **user-assigned managed identities**. No keys and no connection strings
anywhere (`rules/secrets.md`).

| Identity | Roles | Scope |
| --- | --- | --- |
| Gateway | Cognitive Services OpenAI User | the Azure OpenAI resource |
| Gateway | Storage Blob Data Contributor | the storage account |
| Auditor | Storage Blob Data Reader | the storage account |
| Auditor | **Reader** | the Azure OpenAI resource AND the storage account |

`docs/project-brief.md` says "The auditor only reads. It never changes Azure
settings or the event log." With one shared identity that is a promise in prose.
With two it is a role assignment: the auditor identity holds no write role on
anything, so the sentence holds even when the auditor's code is wrong - **as
long as the auditor asks for its own identity.**

That qualifier is the whole mechanism, and it is a seam, not a setting. One App
Service carries both identities, and its identity endpoint will issue a token
for either one to any code in the process that names it. A credential built
without naming a client ID falls back to the `AZURE_CLIENT_ID` the environment
happens to hold: `@azure/identity` documents `managedIdentityClientId` as a
value that "can also be passed through to the `ManagedIdentityCredential`
through the environment variable: `AZURE_CLIENT_ID`". So if part B uses that
name, the auditor silently borrows the gateway identity and its Storage Blob
Data Contributor role, and a wrong write to the event log succeeds with nothing
in the report to show it. So: two
distinctly named variables, `GATEWAY_CLIENT_ID` and `AUDITOR_CLIENT_ID`, neither
of them `AZURE_CLIENT_ID`, and each module builds its credential with its own ID
passed in explicitly. They belong in `.env.example` together.

**The auditor's `Reader` role is not optional.** Both of part D's checks are
management-plane reads - `Microsoft.CognitiveServices/accounts/deployments/read`
and `Microsoft.Storage/storageAccounts/managementPolicies/read`. Neither of the
roles the auditor identity holds without `Reader` grants them: `Storage Blob
Data Reader` is data-plane only, and the auditor must not hold
`Cognitive Services OpenAI User`, which is the gateway's. Without `Reader` both checks return 403 and the report lists
them as "could not run" when the real fault is a missing role assignment.

`Reader` is also the correct ceiling: it grants `*/read`, and
`Microsoft.Storage/storageAccounts/listkeys/action` is an action, not a read, so
the auditor identity cannot obtain storage account keys. Microsoft lists `listKeys`
under Reader and Data Access, Storage Account Contributor, Contributor and Owner -
not under Reader.

The cost: one App Service has a single system-assigned identity, so both must be
user-assigned, and a host carrying several identities must say which one it wants
by client ID. The gateway and the auditor each build their own credential from
their own client ID. They are separate modules already (ADR-0002's work split), so
the seam exists.

### Restricting the public URL, and the bill

- **App Service built-in authentication ("Easy Auth")**: Require authentication,
  Microsoft Entra, issuer tenant only. A stranger with the link gets a sign-in
  page and never reaches the model. Portal configuration; no SDK, no code.
- **A low tokens-per-minute quota** on the `GlobalStandard` deployment. It caps
  the rate, not the total, so it slows a runaway loop rather than stopping it;
  the budget alert below is what catches the total.
- **An Azure Cost Management budget alert** as a backstop after the fact.

No IP allowlist and no rate limiter. `rules/review-calibration.md` lists "Machinery
nobody asked for: rate limits, retries, locks, versioning" as a thing to push
back on, and
`.claude/agents/security-reviewer.md` says the same. An allowlist also breaks the
moment somebody presents from a different room.

### No staging

`docs/DEPLOYMENT.md` rule 2 reads "A project people rely on gets a staging
environment before production." A demo of a fictional company, shown to an
audience, is not that, so the condition is not met. This also avoids a documented
limitation: swap with preview does not work when site authentication is enabled on
a slot, and Easy Auth enables it.

### Tests never call the paid model

`.github/workflows/ci.yml` has no `secrets.*`, no `environment:`, no OIDC and
read-only permissions, so CI cannot reach Azure at all. Tests must work with no
credentials.

The gateway reaches the model through one narrow interface with two
implementations: the real client, and a fake. Tests use the fake, so `npm run
verify` and all four CI jobs need nothing from Azure. One probe test behind
`describe.runIf(...)` calls the real deployment and is run by a person before the
demo - `rules/critical-thinking.md` item 16 says a stand-in proves only itself and
the real thing must be probed once on the case that matters, and
`tests/hooks/codex-reminder.test.ts` already uses that skip-if-unavailable shape.
The detectors and the whole auditor need no model and no stand-in at all.

## Alternatives considered

- **Static Web Apps plus Functions**, or **Container Apps.** Both rejected for a
  demo: two resources, a second auth story and cold starts in the first case; a
  Dockerfile, a registry and scale config nothing needs yet in the second.
- **Sweden Central, West Europe, France Central.** All EU member nations that
  support this model both ways, all acceptable. Germany West Central was chosen
  because Musterhandel GmbH is German. Norway East and Switzerland North support
  the model and are inside Microsoft's EU Data Zone, but they are not EU member
  nations, so under the company's stricter reading of its own `data_zone_eu`
  label a DataZone deployment there would be a deviation. Avoided, so that the
  demo never has to argue the point from the stage.
- **`gpt-5.4-nano`**, the cheapest GA option, rejected: its Data Zone Standard
  availability in the EU is North Europe only, which would have dictated the region.
- **`gpt-5-nano`**, also cheap and available both ways in seven EU regions,
  rejected: it retires on 2027-02-09, about two months from this decision.
- **`gpt-4o-mini` / `gpt-4.1-mini`.** Cheapest of all and ruled out by the
  Deprecated gate above, unless this subscription turns out to have deployed them
  before. Not checked, because the GA options are adequate.
- **`gpt-5.6-terra`**, GA to 2028-01-11, offered both ways in
  `germanywestcentral`, and Microsoft's named replacement for the retired
  `o3-mini` and `o4-mini`. Not compared when this was decided, and not switched
  to now: nothing about the demo needs the extra four months, and changing the
  model would reopen a decision that costs nothing to leave alone. Read this
  first if the deployment outlives the demo.
- **One shared managed identity.** Simpler, and rejected: it would give the
  auditor write access to the event log it audits, contradicting the brief.

## Consequences

- **The demo cannot be shown by someone outside the tenant** without being given
  an account. That is the intended cost of Easy Auth.
- **`docs/formats.md` line 65 is now wrong**: it says the deployment-type mapping
  "is not verified yet". It is verified (see below), and correcting it is a
  separate pull request, because `docs/formats.md` section 3 requires one.
- **`docs/DEPLOYMENT.md` still has no Azure section.** Its own "Other hosts" rule
  says to write the steps there once they have worked. Nothing has run yet, so
  writing them now would be inventing a procedure. That is the first deliverable
  of the Azure setup work, not of this ADR.
- **`.env.example` is still missing**, though `docs/project-brief.md` and ADR-0002
  both promise it. It now has three known entries: `GATEWAY_CLIENT_ID`,
  `AUDITOR_CLIENT_ID`, and the key naming the deployment the gateway sends to,
  which part D reads to know what to check. Part D's two management-plane reads
  need more that B and C also use: the subscription ID, the resource group, the
  Azure OpenAI account name and the storage account name. Every one of those is
  a seam between parts, so the names are agreed with Step 0's contract rather
  than invented by whoever writes the file. It all belongs with the first code
  that reads an environment variable.
- **The Azure OpenAI resource's endpoint must read `shop-ai.openai.azure.com`.**
  Both sample policies approve exactly one destination, and the gateway writes
  the host it sent to, so any other endpoint makes every report under both
  policies carry a destination deviation at high priority. What decides the host
  is the custom subdomain, not the resource name: `az cognitiveservices account
  create` takes `--custom-domain` as its own flag, and leaving it out gives a
  different endpoint for a resource still called `shop-ai`. Check the endpoint
  after creating, not the name in the portal. The subdomain is global across
  `*.openai.azure.com`, so a stranger may already hold it; that is the first
  thing to check, before anything else is created. Otherwise change both policy
  files and say so.
- **The event log blobs are deleted after 180 days.** A lifecycle rule has to
  exist, because `docs/formats.md` rule 4 says a tool that audits "kept forever"
  must not keep its own log forever, and because with no rule at all the
  retention check returns nothing to read and lands as "could not run" in both
  reports, in front of the audience. 180 sits between the strict policy's 90 and
  the relaxed policy's 365, so the strict report carries a retention deviation
  at medium priority and the relaxed report does not: a second rule whose
  verdict changes with the policy and not with the code.
- **Model tables move.** Everything here is a snapshot of 2026-12-07 and must be
  re-read before any resource is created.

## The deployment-type mapping, verified

`docs/formats.md` asks whoever builds the settings reader to map its own labels to
what Azure returns. Against `Microsoft.CognitiveServices/accounts/deployments`:

| Policy label | Azure value |
| --- | --- |
| `global` | `sku.name` = `GlobalStandard` |
| `data_zone_eu` | `sku.name` = `DataZoneStandard` **and** the account's location is an EU member nation |
| `regional` | `sku.name` = `Standard` |

`data_zone_eu` is two fields, not one, and the second one is **the company's
rule, not Microsoft's.** Microsoft's deployment-types article says the EU Data
Zone "follows the Azure EU Data Boundary, which can include European Free Trade
Association (EFTA) countries and regions such as Norway and Switzerland in
addition to EU member states", and that it "can add regions to either data zone
without prior notice". So a `DataZoneStandard` deployment in Norway East is
inside Microsoft's EU data zone.

`docs/formats.md` line 65 calls these "our own labels", and Musterhandel's label
is read deliberately more strictly: `data_zone_eu` is true only when the account
sits in an EU member nation. A company may want processing confined to the
member states whose law it is audited against, and the report says "Technical
deviation confirmed. Legal assessment required.", which is the right thing to
say about a deployment that is inside Microsoft's boundary and outside the
company's. Whoever builds part D implements the strict reading and writes this
reason next to it, because the obvious simplification - trust `sku.name` alone -
silently changes the rule. No policy field expresses the choice and none is
added: `loadPolicy` refuses a document with a field it does not know, so an
invented one would stop the whole audit rather than widen one rule. A company
that wants Microsoft's broader boundary gets a change to part D and a change to
`docs/formats.md`, under its section 3.

**The list of EU member nation regions lives in part D's module**, next to the
code that reads the account's location, and a unit test is its only coverage:
the demo runs one `GlobalStandard` deployment, so no report it produces ever
reaches the `data_zone_eu` branch. Microsoft can add regions to a data zone
without notice, so the list drifts, and a drifting list with no test is a rule
that quietly changes.

`max_log_retention_days` is read from the storage account's management policy:
`rules[].definition.actions.baseBlob.delete.daysAfterModificationGreaterThan`.

**`regional` cannot be shown in Europe with this model.** `gpt-5.4-mini` has no
row at all in the Standard/Regional availability table for Europe, in any
European region, while it is listed for both Global Standard and Data Zone
Standard in `germanywestcentral`. The `regional` label stays in the strict
policy as a rule the company could write; the demo never produces a deployment
that carries it.

## Verification

Read on 2026-12-07 from Microsoft Learn: the model lifecycle and support policy
(the Deprecated stage definition), the model retirement schedule (lifecycle and
retirement dates for every model named here), the Data Zone Standard and Global
Standard region-availability tables for Europe, the deployment-types article (SKU
names and the data-zone processing rule), the Azure OpenAI managed-identity
guidance (Cognitive Services OpenAI User, client ID selection for user-assigned
identities), the blob authorization article (the three Storage Blob Data roles and
which roles grant `listKeys`), App Service authentication, and App Service
deployment slots (the swap-with-preview limitation).

Re-read on 2026-12-07 after the review passes refused this ADR twice: the
retirement schedule (`gpt-5.4-mini` and `gpt-5.4-nano` both 2027-09-21,
`gpt-5.6-terra` 2028-01-11), the region availability tables for Global Standard,
Data Zone Standard and Standard/Regional in Europe, and the deployment-types
article's Data Zone section in full. Two claims were wrong and are corrected:
the lifecycle superlative, and the data-zone rule, which this ADR attributed to
Microsoft while Microsoft's page says the EU Data Zone follows the Azure EU Data
Boundary and can include EFTA countries. The availability claim the whole
decision rests on was right.

**Not verified, deliberately or otherwise:**

- **No Azure resource exists.** Nothing here has been observed running. Every
  statement is about what the documentation says, not about what this subscription
  does.
- **The price of `gpt-5.4-mini` was not checked.** Microsoft Learn does not carry
  pricing. At demo volume the difference between the candidates is cents, so
  lifecycle and availability decided it; if cost ever matters at volume, read the
  pricing page before relying on this.
- **Whether this subscription counts as an existing customer** for the Deprecated
  4.x models was not checked.
