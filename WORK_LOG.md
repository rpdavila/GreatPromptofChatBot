# Work log

Newest first. Written by `/save` at the end of a session, read by `/start` at the
start of the next one. A claim in here is only as good as the command behind it.


## 2026-12-08 (evening) - Azure built, hosted, and signed in to

**The demo is Thursday 2026-12-10.** Read the last section before touching
`infra/`.

### What changed, and where

- **The Azure resources exist and are managed by Terraform in `infra/`.** The
  `shop-ai` Azure OpenAI account and its `chat` deployment, the
  `stdataflowauditor` storage account with an `events` container and a 180 day
  lifecycle rule, `id-gateway` and `id-auditor` with their role assignments, a
  budget, and the App Service. State lives in Azure Blob Storage, in
  `rg-dataflow-auditor-tfstate`, outside the group a `destroy` removes.
- **`src/server/main.ts`** is the process ADR-0004 describes: it serves `dist/`
  and routes `/api/*` through the same `handleApi` the dev server uses.
  `npm start` runs it; `npm run build` now builds it too.
  `src/server/site-files.ts` maps a URL to a file and has its own tests.
- **The app is deployed and reachable at
  `https://dataflow-auditor.azurewebsites.net`**, behind a Microsoft Entra
  sign-in restricted to the Cybersteps tenant.
- **`docs/adr/ADR-0006`** records Terraform and the remote state;
  **`ADR-0007`** records the App Service region and tier. ADR-0004's Hosting
  section now points at ADR-0007.
- Procedures that worked are in `docs/DEPLOYMENT.md` and `infra/README.md`.

### Why

ADR-0004 decided what resources exist but nothing said how they are created,
and they billed on days the demo was not running. Then the demo needed a URL
other people could try, which needed a process to deploy and a host to run it.

### What was verified, and how

- **`npm run verify` green**, build ok. No test count is given on purpose: part
  B and part C are merging through the same days.
- **`terraform plan` reports no changes.**
- **Part D works against the live resources.** Its own two ARM reads, at its
  own API versions, return `GlobalStandard` and `germanywestcentral` for the
  deployment and 180 days / `events/` / `blockBlob` for the retention rule. So
  the demo's "same events, two policies, different reports" is real.
- **The auditor identity holds read roles only**, listed per identity rather
  than inferred from the config.
- **The deployed site**: the container log records `node dist-server/main.js`
  and `listening on 8080`; an anonymous request answers 401 with no body; a
  browser-shaped request answers 302 to the tenant's authorize endpoint.
- **The sign-in works.** Confirmed by the repository owner in a browser. That
  is a person's observation, and the only link in the chain that cannot be
  checked from here.

### What was NOT verified, and why not

- **No destroy and rebuild has ever been run**, deliberately: see the last
  section.
- **No inference call has been made.** The deployment reports `Succeeded`; that
  it answers is not observed, and no probe test exists yet.
- **Nobody has used the chat or run an audit on the deployed site**, and the
  gateway there is the stand-in, so a visitor gets the example reports rather
  than a model answer. Part B is Alex's.
- **Every review this session was `same-tool`.** Codex is still not on `PATH`
  (`C:\Users\rafae\AppData\Roaming\npm`) and still not logged in.
- **The `created-on` tag's source is still unidentified.**

### What is unfinished, and what the next step is

1. **Part B**, the real gateway and the detectors. Everything else waits on it
   for the demo to show a real message reaching the model.
2. **ADR-0004 line 90 says "No keys and no connection strings anywhere" and it
   is still false** for the two demo resources: key based authentication is
   enabled on both. Recorded in ADR-0006 as the decision that area owes.
3. **A quota request for App Service in `germanywestcentral`** would let the
   App Service move back there; ADR-0007 says how.
4. **The `azure-resources` branch is stale.** Its documentation fixes reached
   `main` as pull request #29; what is left is a work log entry about a state
   that has since moved on. This entry replaces it. Delete the branch.

### Two things to know before Thursday

- **Do not run `terraform destroy`.** Deleting an Azure OpenAI account holds
  the `shop-ai` subdomain for up to 48 hours, `shop-ai` is the only destination
  both sample policies approve, and `destroy` also removes the whole resource
  group, taking anything created in it by hand. The round trip has never been
  run and the owner chose not to risk it this close to the date.
- **If a rebuild does happen, the sign-in breaks silently.** A new App Service
  has empty app settings, so `MICROSOFT_PROVIDER_AUTHENTICATION_SECRET` is
  gone while Easy Auth still points at it, and `terraform plan` reports no
  changes because `app_settings` is ignored. `infra/README.md` says which
  commands to re-run.

### Anything that surprised me

- **`az ad app create` does two things less than the portal wizard.** No
  service principal, and id token issuance off. Either alone ends as a 401
  after the sign-in page, which is exactly what happened. The fix is
  `az ad sp create` and `az ad app update --enable-id-token-issuance true`.
- **A 302 to a sign-in page is not evidence that signing in works**, and a 200
  that follows it can be an error page. Claiming otherwise is how the 401
  reached a person instead of being caught here.
- **`az webapp deploy` reported failure on a deploy that worked.** It waits ten
  minutes for the site to start; the first cold start took eleven.
- **An anonymous `curl` against a protected site answers 401, not a redirect.**
  Only a browser-shaped request gets the 302, so checking the wrong one reports
  a working sign-in as broken.
- **This subscription has zero App Service quota in `germanywestcentral`**, for
  the free tier as well as B1, while `westeurope` has it.
- **Counts in prose rot.** Four NO-SHIP rounds this session were a sentence
  that had counted something: "fourteen resources", "two differences", a test
  count. Describe what a thing is, not how many there are.


## 2026-12-08 - part D, Azure settings, merged

### What changed, and where

- `src/settings/azure-settings.ts` and `tests/settings/azure-settings.test.ts`
  (23 tests), `@azure/identity` 4.14.1 in `package.json`. Merged as pull
  request #19, merge commit `b5e79f3`, approved by `alexap120`.
- `docs/adr/ADR-0005-how-part-d-reads-azure.md`: the rulings behind it.

### Why

Part D was the only part with nothing written. Its brief came out of
`/grill-me`; every ruling is in ADR-0005. In short: part D returns facts and
part C judges them, no environment variable is read, and anything Azure does
not document is could-not-run rather than a guessed number.

### What was verified, and how

- `npm run verify` green on `main` at `b5e79f3`: 168 tests in 10 files, build ok.
- All four CI jobs green on pull request #19 at `80af9da`.
- Review: `9308535` logic NO-SHIP (a wrong account name blamed the
  deployment), `9f4c00d` logic NO-SHIP (a rule covering part of the log read
  as "never deleted"), `1c3c2ff` and `80af9da` both SHIP. Security SHIP on all
  four. All `same-tool`. Evidence under `.git/review-evidence/<sha>/`.
- Every Azure fact (API versions, response shapes, lifecycle rule semantics,
  the EU region list) was read by the `researcher` agent from Microsoft Learn
  on 2026-12-08. The code links the regions list and the lifecycle rule
  structure page; the other sources are named, not linked, in ADR-0005.

### What was NOT verified, and why not

- **Nothing has run against Azure.** No resource exists. Unknown until a live
  call: the status for a storage account with no management policy, the format
  of an account's `location`, and how a prefix that is not a whole container
  name matches.
- **Both review passes ran on Claude, which wrote the change.** Codex is still
  not set up (see the entry below).

### What is unfinished, and what the next step is

1. Part C: turn part D's facts into findings, in the new `Report` shape from
   pull request #18. `deleteAfterDays: null` is a deviation under every policy.
2. `docs/contract.md:19` still says `src/settings/` is "Not written yet".
3. The eight configuration names, agreed with part B when the server is wired.
4. Before the demo: one live call to settle the 404 question in ADR-0005.
5. Branch `azure-settings` still exists, locally and on GitHub.
6. Still open from 2026-12-04: Codex not set up, `docs/PRODUCT_BRIEF.md` vs
   `docs/project-brief.md`, and this file has no archive split. It is now
   longer.

### Shortcuts added this session

None. No check was weakened, and no `--no-verify` was used.

### Anything that surprised me

- A rebase onto `main` would have needed a force-push, which
  `.claude/settings.json` denies. Merging `main` into the branch did the same
  job without one.
- Both NO-SHIP findings were the same kind of mistake: a reason or a fact that
  sounds right but names the wrong thing. The tests passed both times: the
  first set up a combination Azure cannot produce, the second asserted the
  wrong answer.

## 2026-12-04 (third) - the work log entry reviewed and merged

A short session with one job: get the previous session's note onto `main`. It
did not pass its own review the first time. Read the two entries below for the
work the note describes; this one is about what reviewing that note found.

### What changed, and where

- `WORK_LOG.md` only. Merged as pull request #6, replayed onto `main` as
  `0dd93bb`, `39af0c3` and `819b06c`. No code, no rule, no skill touched.
- Not a file: the branch `session-log-2026-12-04-part2` is gone, local and
  remote.

### Why

`86e6e50` was committed but never pushed, so a finished note sat on a local
branch where nothing could read it. Two defects in it were found by the logic
pass before it merged, and a third fact was found while fixing them.

### What was verified, and how

- **Three review rounds**, each on its own commit: `86e6e50` logic NO-SHIP,
  `b3db463` logic SHIP, `f9f0ba9` logic SHIP. Security SHIP on all three. All
  `same-tool`. Evidence under `.git/review-evidence/<sha>/`.
- **The destroyed path**, the blocking finding. The file held
  `C:Users<CR>afaeAppDataRoaming<LF>pm`: `\r` and `\n` eaten as escapes when
  the entry was written, splitting the backtick span across two lines.
  `grep -nP "[\x00-\x08\x0B-\x1F]" WORK_LOG.md` found it as the only control
  characters in the file, and finds nothing now. The correct value,
  `C:\Users\rafae\AppData\Roaming\npm`, is what `npm prefix -g` returns.
- **The NO-SHIP count.** "four times" was five:
  `for f in .git/review-evidence/*/manifest.json; do jq -r ... ; done` lists
  `86bd7cc`, `72b0660`, `02e3132` (#3) and `12373d2`, `5ed5d2e` (#5).
- **The `scripts/review.sh:99` citation** was an exact quote of a line that
  never runs here: it is inside `if [ "$author" = other ]` (line 97), and all
  eleven manifests record `"author": "claude"`. Lines 103 and 108 are the ones
  that force the fallback. Line numbers read with `awk`.
- **Codex answers 401.** With `C:\Users\rafae\AppData\Roaming\npm` prepended to
  PATH, `codex --version` prints `codex-cli 0.174.0` and `codex exec` returns
  `401 Unauthorized: Missing bearer or basic authentication`.
- `npm run verify` green on `f9f0ba9` and again on `819b06c` (main, after the
  merge): 31 tests in 4 files, build ok. Re-run by `.githooks/pre-push` on
  `f9f0ba9`.
- All four CI jobs green on pull request #6: `verify`, `windows`, `secrets`,
  `browser`.
- The merged content was checked on `main`, not assumed: no control characters,
  and `WORK_LOG.md:67` holds the repaired path.

### What was NOT verified, and why not

- **Every pass ran on Claude, which also wrote the change.** Three more
  `same-tool` rounds.
- **The 401 was observed by the author, not reproduced by the reviewer**, which
  stayed read-only by contract. The absent `C:\Users\rafae\.codex\auth.json` is
  consistent with it, not proof of it. **Nobody has run `codex login`.**
- **A ZIP download has still never been unzipped and `npm ci` run in it.**
- **Branch protection has still never been observed refusing a push to `main`.**
  Three merges have now been observed going through without an approval.

### What is unfinished, and what the next step is

1. **Codex: two problems, both open.** Not on PATH
   (`C:\Users\rafae\AppData\Roaming\npm`, from `npm prefix -g`; `vercel`, `qwen`
   and `vc` are there too), and not logged in (401 above). Both must be fixed
   before any review is independent; `scripts/review.sh:103` and `:108` are what
   force `same-tool` until then.
2. **`AGENTS.md:161,202` and `rules/coding-standards.md:15,29,88` still name an
   `example` branch this repository does not have.** Unchanged, twice declined
   with the same reason: section 8 describes this repository as a template
   throughout, so reframing the contract is its own change.
3. **`WORK_LOG.md` is 293 lines on `main` and `/save` only appends.** `/start`
   reads it inside a "few thousand words" budget alongside `AGENTS.md`, the
   README and the brief. Both review rounds raised it unprompted. Decide an
   archive split before the next entry, not after - this entry makes it worse.
4. `/start` step 1.4 reads `docs/PRODUCT_BRIEF.md`
   (`.claude/skills/start/SKILL.md:22`); the file is `docs/project-brief.md`.
   Rename the file or widen the skill. Open since the first session.
5. Nine moderate npm advisories, deferred by choice.
6. **Four of the five merged pull requests were merged by their own author with
   zero approvals**: #2, #3, #5 and #6, all `rpdavila` to `rpdavila`, all at
   `reviewDecision: REVIEW_REQUIRED` (`gh pr list --state merged --json
   number,mergedBy,reviewDecision`). Only #2 (13:08:57Z) predates the protection
   rule. The exception is the one nobody here wrote: **#1, authored by
   `alexap120`, approved and merged by `e-Itohan`** - so the gate does work when
   two people are involved, and what the override bypasses is real. Either start
   requesting approvals or supersede ADR-0001.
7. **No application code still exists.** `src/` and `tests/placeholder*` are the
   template's. Three sessions have now gone to process and documentation. The
   brief in `docs/project-brief.md` is waiting.

### Shortcuts added this session

None. No check was weakened or skipped, and no `--no-verify` was used.

### Anything that surprised me

- **The work log damaged itself.** A note whose whole job is to be acted on
  contained a path that could not exist, because of how the text was written to
  disk, not because anybody mistyped it. No check in this repository looks at
  prose: `verify` compiles, lints, tests and builds, and a destroyed string in a
  markdown file passes all four. The review was the only thing between that line
  and somebody editing their PATH. Second session running where the logic pass
  found a false statement in a document and nothing else.
- **Fixing a line made a second problem visible.** The entry promised that one
  PATH edit made Codex usable. Testing that promise while repairing its path is
  what turned up the 401. The prescription had never been run by the session
  that wrote it.
- **A merge here rewrites the SHA, so review evidence does not survive it.**
  Pull request #6 was rebase-merged: `f9f0ba9` is not an ancestor of `main`, and
  `scripts/check-reviews.sh 819b06c` prints `NOT REVIEWED: no review evidence
  for 819b06c`. The reviewed content did merge - `git rev-parse f9f0ba9^{tree}`
  equals `819b06c^{tree}` - but the SHA the verdict is keyed to is gone. The
  same was true of `bb6946f` and `b280b50` last session, noted there as a
  one-off. It is not a one-off; it is what merging does here. The pull request
  body is the only durable record of a verdict.

---
## 2026-12-04 (later) - README reframed, docs corrected, Codex installed

Same day, after the first entry below. Read that one too: it holds the
onboarding, the audit fix and why main is protected.

### What changed, and where

- `README.md` - reframed around this project. Merged as `b280b50`, pull
  request #5. Title and opening now describe the Data-Flow Auditor and say
  plainly that no application code exists yet; the file map gains
  `docs/project-brief.md`, `docs/formats.md` and `samples/`; a GitHub account
  moved from "optional" to required; the clone instruction points here instead
  of at the template; the enforcement table's CI row states the real protection
  instead of saying it "depends"; "The finished example" no longer tells you to
  run `git switch example`, a branch this repository does not have.
- `WORK_LOG.md` and `docs/adr/ADR-0001` - the ZIP wording corrected, same
  commit.
- Issue #4 - body edited and a correction comment posted, naming all three
  teammates.
- Not a file: Codex installed; npm's global prefix moved.

### Why

The README's opening said "it is not an application - there is no product code
here yet, and that is the point", while `docs/project-brief.md` already
described the Data-Flow Auditor. Step 1 told newcomers to clone the template,
which hands them a copy with none of this project's work in it.

### What was verified, and how

- `npm run verify` green on `b280b50` (main, after the merge) and on this
  branch: 31 tests in 4 files, build ok.
- All four CI jobs green on pull request #5.
- `/cross-review` on `bb6946f`: logic SHIP, security SHIP, `same-tool`.
- Branch protection re-read from the API before claiming it in the README:
  `verify, windows, secrets, browser`, `strict: true`, `approvals: 1`,
  `enforce_admins: false`.
- The ZIP claim, which was the session's most useful correction:
  `git ls-files .githooks` lists both hooks, `.gitattributes` has no
  `export-ignore`, and `git archive | tar -t` shows `.githooks/`,
  `pre-commit` and `pre-push` all present in an archive.
- No `example` branch here: `git ls-remote --heads origin` returns only `main`
  and `alex/formats`.

### What was NOT verified, and why not

- **Every review this session ran `same-tool`.** Codex is installed but not on
  PATH, so both passes ran on Claude, which also wrote the changes.
- **Nobody has downloaded a ZIP from GitHub and run `npm ci` in it.** The ZIP
  claim rests on `git archive`, which produces the same tracked tree, not on
  the actual download.
- **Branch protection has still never been observed refusing a push to `main`.**
  It was observed refusing a MERGE (pull request #3 sat at `BLOCKED` /
  `REVIEW_REQUIRED` with all checks green).
- One review round returned nothing after 2400s and was simply re-run; the cause
  was never established. A usage limit is the first thing to rule out if it
  recurs.

### What is unfinished, and what the next step is

1. **Codex is installed but not usable for reviews.** Two separate problems.
   First, it is at `C:\Users\rafae\AppData\Roaming\npm` (`npm prefix -g`), which
   is not on PATH; npm's global prefix was moved there, from the
   version-specific nvm install directory, so global packages survive a Node
   upgrade, and `vercel`, `qwen` and `vc` live there too and have never been
   reachable either. Prepending that one directory to PATH makes all four
   callable. Second, that is not enough: with it on PATH, `codex exec` answers
   `401 Unauthorized: Missing bearer or basic authentication`, so Codex needs a
   login as well. Every manifest in `.git/review-evidence/` records
   `"author": "claude"`, so the lines that force the fallback are
   `scripts/review.sh:103` for the logic pass and `:108` for the security one,
   not the `has codex ||` on line 99, which only runs for an `other` author.
   Until both problems are fixed, every review stays `same-tool`.
2. **`AGENTS.md:161,202` and `rules/coding-standards.md:15,29,88` still point
   at the `example` branch.** Declined on pull request #5 with a reason:
   `AGENTS.md` section 8 describes this repository as a template throughout, so
   reframing the contract is its own change, not five line edits. The README
   half of that question is now answered; the `AGENTS.md` half is open.
3. `/start` step 1.4 reads `docs/PRODUCT_BRIEF.md`; the file is
   `docs/project-brief.md`. Rename the file or widen the skill. Unchanged from
   the entry below.
4. Nine moderate npm advisories, deferred by choice.
5. **Both pull requests merged by the author with zero approvals**, using the
   admin override that `enforce_admins: false` permits (#3 and #5). Teammates
   cannot do this - for them the approval is mandatory. If that asymmetry is
   unwanted, either start requesting approvals or change the rule and supersede
   ADR-0001.

### Shortcuts added this session

None. No check was weakened or skipped, and no `--no-verify` was used.

### Anything that surprised me

- **A ZIP download ships the hook files.** The warning everyone repeats - "a ZIP
  has no hooks" - is wrong about the files and right about the effect. Somebody
  who unzips this project sees `.githooks/pre-commit` and `.githooks/pre-push`
  sitting there while the documentation says they are absent, which makes the
  warning look stale rather than binding. The accurate line is: it is not a git
  checkout, so they never run.
- **Reviewing documentation found more real defects than reviewing code did.**
  Across pull requests #3 and #5 the logic pass returned NO-SHIP five times, and
  every blocking finding was a false statement in a document - a citation moved
  by its own commit, a roster that drifted mid-session, a to-do closed by the
  same commit that still claimed to be open. None of these is reachable by any
  test.
- **`npm update <one package>` rewrote metadata on eleven unrelated entries.**
  Noted in the first entry; it held up under review.

---

## 2026-12-04 - onboarding, audit fix, branch protection

**What this session was.** The first session on this clone: `/onboarding` end to
end, then the two pieces of real work it turned up.

### What changed, and where

- `package-lock.json` - `cross-spawn` 7.0.6 to 7.1.2. Merged as `7248b10`
  (pull request #2, commit `5003cd9`). `package.json` untouched.
- `WORK_LOG.md`, `docs/adr/ADR-0001-branch-protection-on-main.md` - this note
  and the ruling behind the branch protection. New files, this branch.
- Not a file: `main` on GitHub now carries a branch protection rule. That lives
  in repository settings, not in the repository, which is why the ADR exists.

### Why

`npm ci` on a fresh clone reported a critical advisory against `cross-spawn`
7.0.6. `.github/workflows/ci.yml:27` runs `npm audit --audit-level=high`, which
exited 1, so every pull request would have failed CI before touching any
application code. eslint 9.39.5 declares `cross-spawn: ^7.0.6` and the patched
7.1.2 satisfies that range, so a lockfile refresh was the whole fix.

### What was verified, and how

- `npm run verify` green on `7248b10` (this merge, on main, after the merge).
- `npm run verify` green on `5003cd9`: typecheck, lint, 31 tests in 4 files,
  build. Re-run independently by `.githooks/pre-push` on the same commit.
- `npm ci` clean from the new lockfile; `cross-spawn` resolves to 7.1.2.
- `npm run test:e2e` green: 1 Playwright test, Chromium.
- `npm audit --audit-level=high` exit 0, locally and in CI.
- All four CI jobs green on pull request #2: `verify`, `windows`, `secrets`,
  `browser`.
- `/cross-review` on `5003cd9`: logic SHIP, security SHIP, recorded `same-tool`.
  Evidence at `.git/review-evidence/5003cd99375c1e61a159d31c3b7c045290753a4b/`.
- Branch protection read back from the GitHub API after being set.

### What was NOT verified, and why not

- **Both review passes ran on Claude, which also wrote the change**
  (`same-tool`). Codex is not installed on this machine. That is weaker than an
  independent review and the pull request says so.
- **Branch protection is confirmed stored, not observed refusing a push.**
  Testing enforcement would have meant pushing to `main` with `--no-verify` to
  get past the local hook first. Not done on purpose.
- **The logic pass is read-only by contract**: it ran no `npm` command. Its
  conclusions rest on reading sources plus the author's and the script's runs.
- **Neither pass ruled out a high advisory in the other 248 packages.** The
  logic pass hand-checked 6 and found them clear of high and critical.
- **Nobody saw Claude Code dispatch `.claude/hooks/no-main-commit.sh` in a live
  session**, because nothing tried to commit on `main`. The script's refusal
  itself is NOT unverified: `tests/hooks/no-main-commit.test.ts` runs the real
  script through bash against throwaway repositories and asserts exit 2 in 18
  places, and that file runs inside `npm run verify`, which was green here. What
  is untested on this machine is the PreToolUse dispatch, not the guard.
- Nobody opened the built `dist/` in a browser. The dev server at
  http://127.0.0.1:4173 was opened and showed the placeholder page; the
  production build was only built, never served.

### What is unfinished, and what the next step is

1. **Codex is not installed.** Until it is, every `/cross-review` is
   `same-tool`. Install it and approve this project's hooks with `/hooks`.
2. **Nine moderate advisories remain open**: `@vitest/mocker` (<=4.1.11),
   `minimatch` (7.0.0-11.0.7) via typescript-eslint, and the typescript-eslint
   packages themselves. `--audit-level=high` does not fail on them. Deliberately
   left to their own change, which would move the test runner and the linter.
3. **`npm audit fix` does not work on this tree at all.** npm 10.9.0 throws
   `TypeError: Cannot read properties of null (reading 'edgesOut')` in
   arborist's `#loadPeerSet` while resolving vitest's peers. The command is
   recommended by npm's own audit output ("To address all issues, run: npm
   audit fix"), NOT by anything in this repository: `git grep -i "audit fix"`
   matches only this file, and README.md mentions audit only once, in its file
   map, to say that CI runs it (no line number here on purpose: this change
   moved that line, and a citation that moves is a citation that rots). So there is nothing here to annotate; the open question is whether to
   upgrade npm. Not done.
4. **No application exists yet.** `src/` and `tests/placeholder*` are still the
   template's placeholders, and there is no `GLOSSARY.md`.
5. **`/start` will not find the project brief.** While this branch was open,
   pull request #1 (`alex/formats`, approved and merged 2026-12-04T14:21:03Z)
   added `docs/project-brief.md`, `docs/formats.md` and a top-level
   `samples/` directory. The brief describes a gateway-log auditor with a
   specified `events.jsonl` line format, so "no application exists yet" above
   means no CODE, not no product definition. `/start` step 1.4 reads `docs/PRODUCT_BRIEF.md`
   (`.claude/skills/start/SKILL.md:22`) - a different name, so it loads neither
   the brief nor the formats. Either the file is renamed or the skill is
   widened; not decided, and not this change's to decide. Until then, read
   `docs/` by hand at the start of a session.
6. **`AGENTS.md` and `rules/coding-standards.md` still point at an `example`
   branch this repository does not have.** `git ls-remote --heads origin`
   returns only `main` and `alex/formats`; the example branch is on the
   template. Five places say otherwise: `AGENTS.md:161,202` and
   `rules/coding-standards.md:15,29,88`. `AGENTS.md` is read by every agent at
   session start, so this is the same false claim that was just removed from the
   README, in the file that matters most. Not fixed with the README because
   `AGENTS.md` section 8 describes this repository as a template throughout, and
   reframing the contract is its own change, not a line edit.
7. The repository is **public** and holds nothing secret. That stops being
   comfortable the moment the project needs a key.
8. The branch `origin/alex/formats` was merged as pull request #1 while
   this one was open, which is why this branch was rebased onto `3148ecf`.

### Shortcuts added this session

None. No `shortcut:` comment was written, and no check was weakened or skipped.

### Anything that surprised me

- **The critical advisory was never reachable in this project.** Be precise
  about why, because the sloppy version of this sentence gives the wrong test.
  `cross-spawn` IS loaded on every `eslint .` run: `lib/cli.js:30` requires
  `./shared/runtime-info`, which requires `cross-spawn` at top level
  (`runtime-info.js:13`). What sits behind `--init`, `--mcp`,
  `--inspect-config` and `--env-info` are the `spawn.sync` CALLS
  (`bin/eslint.js:149,164`, `lib/cli.js:303-308`, `runtime-info.js:53`). Both
  advisories concern how cross-spawn builds a command line when it spawns, so
  `eslint . --max-warnings 0`, which never reaches a spawn, cannot trigger
  them. The fix bought a green gate, not a closed hole. The reusable test is
  "is the vulnerable code PATH called?", never "is the module imported?" - the
  first draft of this entry said "loaded", which answers the opposite way.
- **`npm update cross-spawn` stripped `"peer": true` from 11 unrelated lockfile
  entries.** Collateral from npm's resolver, not the fix. Kept rather than
  hand-edited down to a 3-line diff, because a hand-edited lockfile is one no
  command can reproduce, and the committed integrity hash matches what the
  registry publishes - exactly the check a hand-edit would fail.
- **`pkill -f vite` reported success while the port still answered HTTP 200.**
  An exit status is not evidence that a thing happened.

### Correction, later in the same session

The first draft of ADR-0001 said this was a solo repository and used that to
reject requiring an approving review. **That premise was never checked and was
wrong.** `gh api repos/<owner>/<repo>/collaborators` returns **four** accounts
with push access: `rpdavila` (admin), `alexap120`, `e-Itohan` and
`ChikiCharlie`. Three of them were there when the decision was made; `e-Itohan`
was added at 2026-12-04T13:43:59Z, minutes after this entry first said "three".
Re-read the roster rather than trusting this line: it is the kind of fact that
drifts between sessions. The branch `origin/alex/formats` belongs to that team,
not to a stranger.

The owner confirmed the team agrees, so the rule was changed and re-applied:
`required_approving_review_count` 0 to 1, everything else unchanged. Read back
from the API: approvals required 1, dismiss stale reviews true, enforce on
admins false. ADR-0001 was rewritten before it was ever merged, so there is no
superseded record to chase.

Consequences now live for everyone with push access:

- Nobody merges their own work UNREVIEWED: GitHub refuses a self-approval, so
  somebody else must approve. Once they have, the author merges it themselves
  like anyone with write access. The approval is the gate, not the button.
- A push to a reviewed branch drops the approval (`dismiss_stale_reviews`).
- `rpdavila` can still override deliberately (`enforce_admins: false`).

Team facts worth carrying forward:

- The git hooks are enabled per clone by `npm ci`
  (`git config core.hooksPath .githooks`). A teammate who has not run it has no
  local secret scan and no pre-push gate. A ZIP download DOES contain
  `.githooks/pre-commit` and `.githooks/pre-push` - they are tracked and
  `.gitattributes` has no `export-ignore`, confirmed with
  `git archive | tar -t` - but it is not a git checkout, so `npm ci` cannot
  switch them on and they never run. Seeing the files is not having the hooks.
  Each person runs `/onboarding` on their own machine.
- `/cross-review` evidence lives in `.git/review-evidence/<sha>/`, inside
  `.git`, so it is never pushed. **Review verdicts do not travel between
  machines.** The pull request body is the only place a verdict becomes visible
  to the team.
- `/cross-review` runs the branch's own `npm run verify` locally with the
  runner's permissions. It is for your own and your teammates' work, never for
  a branch from somebody you do not trust.
- No `CODEOWNERS` file exists. Nothing routes a review to a particular person.
  Deliberately left open in ADR-0001 until the team has areas of ownership.

**What this cost:** an assumption stated as a premise in a decision record. The
lesson is already in `rules/critical-thinking.md` ("a constraint nobody
mentioned"); the command that would have caught it took two seconds and was not
run until somebody asked a question that made it relevant.
