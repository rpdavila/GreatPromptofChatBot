# ADR-0007: The App Service runs in West Europe, because Germany West Central has no quota for it

- **Status:** accepted
- **Date:** 2026-12-08
- **Decided by:** the repository owner, in a session with Claude Code

## Context

`docs/adr/ADR-0004-azure-demo-decisions.md` decided **one Azure App Service,
Linux, Node, in `germanywestcentral`**, and said so twice: once for the host,
and once as "**Every resource sits in `germanywestcentral`**: the App Service,
the storage account and the Azure OpenAI resource ... it is one decision made
once rather than three times."

The App Service was the last resource ADR-0004 describes that did not exist.
When it was declared in `infra/` and applied, Azure refused it:

```
Operation cannot be completed without additional quota.
Current Limit (B1 App Service instances): 0
Current Usage: 0
Amount required for this deployment (B1 App Service instances): 1
```

This is not a configuration error and not a tier problem. The same request with
`F1`, the free tier, fails the same way: `Current Limit (F1 App Service
instances): 0`. The subscription simply has no App Service instance quota in
that region. A free-tier plan created in `westeurope` succeeded immediately and
was deleted again, which is how the limit was shown to be regional rather than
subscription-wide.

ADR-0004 anticipated the shape of this without naming it. It had already
recorded that the region does not matter here: "No policy rule reads the
location of the App Service or the storage account, so nothing in a report
depends on this."

## Decision

**The App Service plan and the web app sit in `westeurope`. Everything else
stays in `germanywestcentral`.** ADR-0004's "every resource sits in
`germanywestcentral`" is superseded for these two resources and for nothing
else.

**The tier is `B1`.** ADR-0004 pinned Linux, Node and the region but not the
tier, so this is decided here. Not for its features but for its failure mode:
Microsoft's limits give the free tier 60 CPU minutes and 165 MB of outbound
traffic a day, and "if an app exceeds the CPU (Short), CPU (Day), or Bandwidth
quota, the app is stopped until the quota resets. During this time, all
incoming requests result in an HTTP 403 error", resetting at midnight UTC. The
demo is a URL several colleagues click through, so a site that stops mid-session
with no way to restart it is the outcome worth paying about thirteen euro a
month to avoid. `B1` also carries Always On, which the free and shared tiers do
not, so the first visitor after a quiet period does not wait for a cold start.

**The App Service is the one resource in `infra/` that bills whether or not
anybody uses it.** Everything else is metered by use or costs cents. It is
worth removing when the demo is over, and `infra/README.md` says so.

## Alternatives considered

- **Request the quota in `germanywestcentral`** (`aka.ms/azure-quota`, provider
  App Service). The option that would keep ADR-0004 whole, and still open: a
  small increase on a pay-as-you-go subscription is often approved quickly. Not
  chosen as the path because "often" is not a schedule, the demo is on
  2026-12-10, and only the subscription owner can file it. **If it is granted,
  moving back is a region change on two resources and a line in this ADR.**
- **Another EU region**, such as `northeurope` or `francecentral`. Not probed.
  `westeurope` was tried first, worked, and is on this repository's own list of
  EU member nation regions, so there was no reason to shop further.
- **The free tier**, in the hope that its quota was tracked separately. Probed:
  also zero. The limit is on App Service instances in the region, not on a
  SKU.
- **Show the demo from a laptop** with `npm run dev`, as it has been shown so
  far. Rejected because the stated requirement is that other people can try it
  themselves, which needs a URL.

## Consequences

- **No report changes.** No policy rule reads the App Service's location, which
  ADR-0004 already recorded. The strict and relaxed reports are decided by the
  deployment's SKU, the account's location and the storage retention rule, and
  all three are still in `germanywestcentral`.
- **`shop-ai` stays in Germany**, so the `data_zone_eu` argument the demo rests
  on is untouched. The deployment is `GlobalStandard` and therefore labelled
  `global` either way, which is the deviation the strict policy is meant to
  report.
- **Message text now passes through West Europe.** The gateway holds each
  message in memory before forwarding it (`docs/project-brief.md`), and that
  process will run on this App Service. West Europe is the Netherlands, an EU
  member state, and it is on the list in `src/settings/azure-settings.ts` that
  part D uses for exactly this judgement, so the stricter reading of
  `data_zone_eu` still holds for the compute as well as for the model. Worth
  knowing before somebody asks it from the floor.
- **Two regions to remember instead of one**, which is the cost ADR-0004 was
  trying to avoid when it put everything in one place. This ADR is the mitigation:
  the reason is written down once, next to the resource, and `infra/main.tf`
  carries a comment pointing here.
- **Sign-in is configured, and a client secret now exists.** ADR-0004's Easy
  Auth is on: require authentication, Microsoft Entra, one tenant's issuer.
  App Service does it in front of the process, so no application code is
  involved. The cost is a credential: Microsoft's own guidance is that the
  provider stores "a client secret ... as a slot-sticky application setting
  named `MICROSOFT_PROVIDER_AUTHENTICATION_SECRET`", and without one "sign-in
  operations from the service use the OAuth 2.0 implicit grant flow, which we
  do not recommend". So there is a secret, it lives in the App Service's own
  settings and never in this repository, and `rules/secrets.md` allows exactly
  that. It is not the kind of key ADR-0004 was ruling out: the gateway and the
  auditor still reach Azure OpenAI and the storage account by managed identity
  with no key at all.
- **Terraform ignores `app_settings` on the web app.** The sign-in secret lives
  there and is set outside Terraform, so without this every plan would offer to
  delete it, and would print its value.

## Verification

Observed on 2026-12-08, in this subscription:

- **The quota refusal**, for `B1` and for `F1`, in `germanywestcentral`, with
  `Current Limit: 0` and `Current Usage: 0` in both messages.
- **`westeurope` has quota**: a free-tier Linux plan was created there, then
  deleted. `az appservice plan list` afterwards returns nothing, and
  `terraform plan` reported no unexpected changes.
- **The resources exist as declared**: `az webapp show` returns `state:
  Running`, `httpsOnly: true`, `location: West Europe`, `linuxFxVersion:
  NODE|22-lts`, `alwaysOn: true`, `appCommandLine: npm start`, and both
  `id-gateway` and `id-auditor` attached.
- **`terraform plan` reports no changes** after the apply.
- **The application is deployed.** The container log records
  `node dist-server/main.js` and `listening on 8080`, an anonymous request
  answers `401` with no body, and a request carrying a browser's
  `Accept: text/html` answers `302` to
  `login.microsoftonline.com/<tenant>/oauth2/v2.0/authorize` with this
  registration's client ID and the `/.auth/login/aad/callback` redirect URI.
- **The sign-in failed the first time it was tried by a person, with 401**, and
  the redirect above is why that was not caught sooner: it proves the request
  reaches Microsoft, not that signing in works. `az ad app create` registers an
  application and does two things less than the portal's wizard, and each alone
  is enough to end in that 401. There was **no service principal**, so the
  application existed in the directory but not as something a tenant can sign
  in to; and **id token issuance was off**, while App Service asks for
  `response_type=code+id_token`. Both were corrected, and the authorize
  endpoint now returns a page titled "Sign in to your account" carrying no
  `AADSTS` error code.
- **The sign-in works.** Confirmed on 2026-12-08 by the repository owner,
  signing in through a browser with a Cybersteps account after the two fixes
  above. This is a person's observation, not a command's: it is the only part
  of the chain that cannot be checked from here.
- **The free-tier limits quoted above** were read on 2026-12-08 from Microsoft
  Learn: "Azure App Service quotas and metrics" for the stop-and-403 behaviour,
  and the App Service limits table in "Azure subscription and service limits"
  for 60 CPU minutes a day, 165 MB bandwidth and Always On by tier.

Not verified:

- **Whether the application behaves once signed in.** The sign-in itself works
  (see above), but nobody has used the chat or run an audit through the
  deployed site. The gateway there is still the stand-in, so what a visitor
  gets today is the example reports, not a real model answer.
- **The quota request has not been filed**, so whether `germanywestcentral`
  would grant it is unknown.
