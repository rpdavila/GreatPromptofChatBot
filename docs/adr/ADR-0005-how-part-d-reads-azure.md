# ADR-0005: Part D returns facts, and refuses to guess what Azure does not document

- **Status:** accepted
- **Date:** 2026-12-08
- **Decided by:** the repository owner, in a session with Claude Code

## Context

Part D (`src/settings/azure-settings.ts`, merged in pull request #19) reads the
Azure settings behind two rules: `allowed_deployment_types` and
`max_log_retention_days`. Several of its rulings are not visible from the
code alone, and each one has an obvious simplification that would silently
change what a report says. This records them so they are not re-decided.

## Decision

1. **Part D returns facts, part C judges them.** `docs/contract.md` section 1
   puts the four checks in `src/auditor/`. Part D returns a deployment label
   (or `null`), the raw SKU and location, and the event log's delete-after
   days, or a could-not-run reason. It never sees a policy.
2. **No environment variable is read.** The eight values arrive as one
   parameter object. Their names are a seam with part B (ADR-0004,
   Consequences) and are agreed where the server is wired up.
3. **`@azure/identity` plus plain `fetch`**, not the Azure management SDKs:
   one dependency for three GETs, and the status code stays in hand.
4. **"No enabled rule deletes the event log" is a fact, `null`**, reported as
   kept forever. It is not could-not-run, which a reader cannot tell apart from
   a missing role.
5. **Could-not-run wherever Azure's meaning is not documented or the rule
   cannot be read whole**, rather than a guessed number:
   - a 404 on the management policy: Microsoft does not document the status for
     an account with no policy, and a wrong name answers 404 too. This keeps
     ADR-0004's "with no rule at all ... lands as could not run" true;
   - two matching delete rules with different days: Microsoft documents which
     action wins between different actions, not between two deletes;
   - a delete rule that covers only part of the log (a narrower prefix, or a
     blob index filter);
   - a delete rule on creation or last-access time.
6. **A rule counts only if it lists the event blob type**, passed in, because
   part B chooses it.
7. **`swedensouth` is not on the EU member nation list.** Microsoft's regions
   list gives it no row, so its country is not confirmed there. Missing a
   region reports a deviation a person can check; a wrong entry would hide one.

## Alternatives considered

- Part D writes the two checks itself: rejected, it contradicts the contract
  table and moves part C's work.
- Reporting the longer of two disagreeing delete rules, or treating a 404 as
  never deleted: rejected, each states a guess as a fact.
- Ignoring blob types: rejected, it can report a deletion that never happens.

## Consequences

- Part C must handle `deleteAfterDays: null` as a deviation under every policy.
- Rule 5's 404 case may become "never deleted" if a live call shows that Azure
  answers 404 for an account with no policy, distinguishably from a wrong name.
  **That call has now been made, and the two are distinguishable.** See the
  amendment below.
- The account location is compared lower-cased without spaces, because no
  Microsoft page states its format.
- The Cognitive Services API version is `2024-10-01`, the newest the REST
  reference documents for these GETs; the template reference lists newer ones.

## Amendment, 2026-12-08: the 404 call was made

Added on the `azure-resources` branch, by Claude Code, while building the Azure
resources ADR-0006 manages. **Rule 5 is unchanged.** This records an
observation the decision above asked for and could not get, because when it was
written no Azure resource existed. Changing the ruling is for whoever owns part
D.

`stdataflowauditortfstate`, the Terraform state backend created on 2026-12-08,
is a real storage account with no management policy, which is the case rule 5
could not test. Both GETs below used the API version in
`src/settings/azure-settings.ts`, `2026-09-01`:

| Case | Status | `error.code` |
| --- | --- | --- |
| Real account, no management policy | 404 | `ManagementPolicyNotFound` |
| Storage account name that does not exist | 404 | `ResourceNotFound` |

The messages differ too: "No ManagementPolicy found for account
stdataflowauditortfstate" against "The Resource
'Microsoft.Storage/storageAccounts/stnosuchaccount9173' ... was not found".

So the status code alone is not enough, as rule 5 says, but the body
distinguishes the two cases. Part D could report `deleteAfterDays: null`, kept
forever, for `ManagementPolicyNotFound` and keep could-not-run for everything
else, which is the stricter reading, on its own terms: a fact of "kept
forever" is a deviation under both sample policies, while a skipped check is
not a finding at all. No motive is borrowed from ADR-0004 here. Its only words on this are a
consequence of the lifecycle rule it requires, and they treat could-not-run as
the outcome to avoid, not as a safeguard: with no rule "the retention check
returns nothing to read and lands as could not run in both reports, in front of
the audience" (ADR-0004, Consequences).

Two cautions before anybody acts on this. The error code is not documented on
the Microsoft page rule 5 cites; it was read off a live answer in one
subscription on one day, which is weaker evidence than a documented contract
and can change without notice. And a 403 from a missing role still answers
before any of this, so the could-not-run path stays necessary.
