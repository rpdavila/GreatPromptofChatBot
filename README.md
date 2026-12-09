# Data-Flow Auditor

A tool that sits between staff and an internal AI model and reports what left the
building. It reads two things - a gateway log of what was sent and where, and
Azure settings read only - and produces a report measured against the company's
own policy file. The message text itself is never stored; there is no field for
it. `docs/project-brief.md` is the brief, `docs/formats.md` defines the
`events.jsonl` line, and `samples/` holds example logs and policies.

**What runs today:** the front end, talking over HTTP to `/api/chat` and
`/api/audit`; part B, the gateway, whose chat runs the detectors, writes one
event and forwards the message to the Azure OpenAI deployment named by the
three `AZURE_OPENAI_*` settings, signed in with `az login` (ADR-0010), or to a
fake model that sends it nowhere when they are not set, and whose
audit checks the request and calls the report builder; a local event log
(`data/events.jsonl`, started as a copy of `samples/events.example.jsonl`);
fake Azure settings chosen by `AZURE_SETTINGS`; a fake staff ID, `DEV_STAFF_ID`,
refused when `NODE_ENV` is production; the auditor's event reader, policy
loader, four checks and report builder; and part D's reader for the Azure
settings, which nothing calls yet. The Azure event store, reading the real
staff ID and the production server are not written yet. Around them is the way of working: the rules the
agent reads, the review passes that check its work, the commands that verify
every change, and the automation that runs them.

This repository began as the [Cybersteps Training
Starter](https://github.com/CyberstepsDE/VibeEngineering) template, and most of
what follows is that way of working, unchanged.

## What is inside

Every tracked file, and why it is there:

```text
.
├── AGENTS.md                          - the contract: rules an AI agent reads before doing anything
├── CLAUDE.md                          - a stub that points Claude Code at AGENTS.md
├── README.md                          - this file
├── WORK_LOG.md                        - what each session did, written by /save, read by /start
├── LICENSE                            - MIT
├── rules/                             - the detail behind AGENTS.md, one topic per file
│   ├── less-is-more.md                - gate 1: not a single unnecessary character
│   ├── facts-only.md                  - gate 2: no claim without a citation
│   ├── critical-thinking.md           - trust nothing until checked; the lenses every change is checked with
│   ├── do-exactly-what-was-asked.md   - build what was asked; a doubt is a question, not an improvement
│   ├── coding-standards.md            - shape of the code: one module, one job, one home per rule
│   ├── secrets.md                     - nothing secret ever touches version control
│   ├── review-calibration.md          - what a review finding is worth, and how to decline one
│   └── what-checks-prove.md           - what a green check does and does not tell you
├── .claude/
│   ├── settings.json                  - hook wiring (session reminder, commit guard, critical-thinking reminder), force-push denied
│   ├── agents/                        - the team of subagents
│   │   ├── reviewer.md                - review pass 1 of 2: attacks the logic
│   │   ├── security-reviewer.md       - the security pass: holes only, skipped on a prose-only diff
│   │   ├── researcher.md              - checks facts against live sources before they get written
│   │   └── ux-reviewer.md             - walks a UI change as a first-time user
│   ├── hooks/
│   │   ├── no-main-commit.sh          - blocks a commit on the main branch (Claude Code only)
│   │   └── critical-thinking-reminder.sh - a short reminder on every message (Claude Code and Codex)
│   └── skills/                        - named routines you trigger by typing their name
│       ├── onboarding/SKILL.md        - /onboarding: a guided first session for somebody new here
│       ├── start/SKILL.md             - /start: load context before acting
│       ├── grill-me/SKILL.md          - /grill-me: the agent interviews you before building
│       ├── cross-review/SKILL.md      - /cross-review: the review passes on the committed branch
│       ├── save/SKILL.md              - /save: write down what happened for the next session
│       ├── grill-with-docs/, grilling/ - interview that also records decisions and terms
│       ├── codebase-design/           - vocabulary for designing deep modules
│       ├── domain-modeling/           - glossary and decision records
│       ├── improve-codebase-architecture/ - find modules worth deepening
│       ├── diagnosing-bugs/           - a reproducible failing loop before any theory, then the fix, with a regression test where one can reach the bug
│       └── THIRD_PARTY.md             - the six skills above come from mattpocock/skills (MIT)
├── .agents                            - a symlink to .claude, so other agent tools find the same config
├── .codex/hooks.json                  - the same critical-thinking reminder for Codex (trust it once with /hooks)
├── .githooks/                         - git hooks for every tool and person, enabled by npm ci in a git checkout
│   ├── pre-commit                     - scans staged changes for secrets (when gitleaks is installed)
│   └── pre-push                       - refuses a push to main or a red clean checkout; warns when unreviewed
├── scripts/
│   ├── review.sh                      - runs the review passes on the other tool, records the verdicts
│   ├── prose-only.sh                  - does a diff touch prose only, and so owe no security pass
│   ├── check-reviews.sh               - does this commit carry the verdicts it owes
│   └── read-review-verdict.sh         - reads one verdict, strictly
├── .github/
│   ├── workflows/ci.yml               - CI: typecheck, lint, test, build, audit and a secret scan on every pull request, on Linux and on Windows
│   └── pull_request_template.md       - what a pull request here must say
├── docs/
│   ├── adr/                           - settled decisions, one file each; read one before changing what it governs
│   ├── project-brief.md               - what this tool is for and what it deliberately does not do
│   ├── formats.md                     - the events.jsonl line and the policy file, defined
│   ├── contract.md                    - the shapes and the two endpoints the parts build against (Step 0)
│   ├── architecture.drawio            - how a request travels through the code, as a draw.io diagram pinned to a commit
│   ├── architecture.png               - the same diagram exported, so it renders on GitHub without draw.io
│   ├── DEPLOYMENT.md                  - for the agent: putting a project online, when the person wants it (any host)
│   └── LAB.md                         - a worked example: one app built stage by stage, taken online with Vercel
├── infra/                             - the demo's Azure resources as Terraform (docs/adr/ADR-0006)
│   ├── main.tf                        - the fourteen resources, among them the resource group a destroy deletes, the OpenAI account and its deployment, the storage account and its retention rule, the two identities and their roles, and the budget
│   ├── versions.tf                    - the provider pin, and the remote state backend
│   ├── variables.tf                   - the only two values not written down here: the subscription and the budget address
│   ├── outputs.tf                     - the endpoint and the names parts B to D need
│   ├── terraform.tfvars.example       - copy to terraform.tfvars, which is never committed
│   ├── .terraform.lock.hcl            - pins the provider, the way package-lock.json pins the dependencies
│   └── README.md                      - build it, tear it down, and what to know before you do
├── samples/                           - example gateway logs (one valid, one invalid), two policy files and three example reports
├── src/                               - the application, one folder per part (docs/contract.md section 1)
│   ├── shared/                        - the contract: the shapes every part builds against
│   │   ├── event.ts                   - the event log line (docs/formats.md section 1)
│   │   ├── policy.ts                  - the policy file (docs/formats.md section 2)
│   │   ├── report.ts                  - Finding, CheckResult, Report, and the legal sentence, in one place
│   │   ├── api.ts                     - the chat and audit endpoints, and what an error looks like
│   │   ├── azure-settings.ts          - the Azure settings facts part D reads and part C judges
│   │   └── time.ts                    - what counts as a UTC timestamp, for the event log and an audit's period
│   ├── gateway/                       - part B
│   │   ├── chat.ts                    - /api/chat: detects, writes one event, then forwards the message
│   │   ├── detectors.ts               - IBAN, card number, email and the policies' custom detectors
│   │   ├── model-client.ts            - where a message is forwarded: Azure OpenAI, or a fake model
│   │   ├── audit.ts                   - /api/audit: refuses a bad policy or period, then runs the report builder
│   │   ├── event-store.ts             - where the event log is kept: today a local file
│   │   ├── settings-source.ts         - where an audit gets the Azure settings: two fakes today
│   │   └── stand-in.ts                - the Step 0 stand-in, now used only by two tests
│   ├── auditor/                       - part C
│   │   ├── event-reader.ts            - reads the event log and counts the lines it could not read
│   │   ├── policy-loader.ts           - reads the policy file and reports every problem at once
│   │   ├── never-send.ts              - the never_send check
│   │   ├── approved-destinations.ts   - the approved_destinations check
│   │   ├── deployment-types.ts        - the allowed_deployment_types check, from part D's facts
│   │   ├── log-retention.ts           - the max_log_retention_days check, from part D's facts
│   │   ├── wording.ts                 - every sentence a finding, a warning or a could-not-run reason carries
│   │   └── report-builder.ts          - policy, event log, period and Azure settings in, the Report out
│   ├── settings/azure-settings.ts     - part D: reads the deployment type and the event log retention from Azure
│   ├── server/
│   │   ├── api-routes.ts              - the two endpoints as one function, for the dev server and the production process
│   │   └── server-gateway.ts          - picks each part of the gateway from the environment
│   ├── main.tsx                       - starts the page with the HTTP gateway client
│   ├── ui/                            - part A, the front end: the assistant page (/), the auditor page (/auditor), report view, HTTP client
│   └── styles.css
├── tests/
│   ├── shared/contract.test.ts        - the example reports against the shapes, the policies, the event reader, the checks and the report builder
│   ├── auditor/                       - the event reader, the policy loader, the four checks and the report builder
│   ├── settings/                      - part D against recorded Azure answers
│   ├── server/                        - the endpoints: status codes, bad requests, errors
│   ├── ui/                            - the front end: unit tests, and *.browser.test.ts in a real browser over HTTP
│   └── hooks/                         - fixtures for the commit guard, the push hook, the verdict reader and the Codex reminder; keep them
├── index.html, vite.config.ts         - Vite app shell
├── tsconfig*.json, eslint.config.js   - TypeScript strict + ESLint, zero warnings allowed
├── playwright.config.ts               - browser test setup
├── package.json, package-lock.json    - scripts and pinned dependencies
├── .nvmrc                             - the Node version, picked up by nvm automatically
├── .env.example                   - the names of the settings, never their values
├── .gitattributes                     - LF line endings on every machine, Windows included
└── .gitignore                         - what never gets committed (.env files above all)
```

Three words worth defining once:

- **Agent** - the AI tool doing the typing (Claude Code, Codex CLI, or similar).
  You talk to it in plain language; it reads and writes the files above.
- **Skill** - a routine in `.claude/skills/` you trigger by typing its name, like
  `/start`. It is instructions in plain English for the agent, not a program.
- **CI** (Continuous Integration) - a robot on GitHub that repeats the same checks
  on every pull request, so nobody has to remember to run them by hand. It runs
  only once the project is on GitHub; a local project has none.

## Requirements

- **Git, Node.js 22.12 or newer, and jq.** Git keeps the history; Node.js runs the
  app and its checks (`.nvmrc`); jq is used by the commit hook (and so by its
  tests in `npm run verify`) and by the review script.
- **Only for `infra/`: Terraform and the Azure CLI**, plus an Azure account with
  the subscription the demo runs in. Nothing else in this repository needs
  them: `npm run verify` and CI never reach Azure, by design
  (`docs/adr/ADR-0004`), which also puts the one test that does call the real
  deployment behind `describe.runIf(...)`, for a person to run before the demo.
  Read `infra/README.md` before running anything there.
- An AI coding agent: [Claude Code](https://code.claude.com), Codex CLI, or
  similar. The template is written for any of them. Having BOTH Claude Code and
  Codex makes the review independent (one writes, the other reviews); with one
  tool, both passes run on it and are recorded as `same-tool`.
- Recommended: [gitleaks](https://github.com/gitleaks/gitleaks), so a secret is
  caught on your machine before it leaves it. Without it the commit hook warns and
  CI still scans.
- **A [GitHub](https://github.com) account with access to this repository.** Not
  optional here: `main` is protected, so every change reaches it through a pull
  request with green checks and one approving review.

### Windows

Run these once in PowerShell. Windows may ask for administrator approval for
Node.js; only you can give it. Skip what you already have (check with
`git --version`, `node --version`, `jq --version`, `claude --version`).

```powershell
winget install --id Git.Git -e --source winget
winget install --id OpenJS.NodeJS.LTS -e
winget install --id jqlang.jq -e
winget install --id Gitleaks.Gitleaks -e
irm https://claude.ai/install.ps1 | iex
```

Then **close every terminal and open a new PowerShell**, so Windows finds the new
tools. Git for Windows matters twice: Claude Code runs its commands and this
template's hooks through its Git Bash. Use Node.js LTS from the installer above
rather than a version manager. Keep projects outside OneDrive or other synced
folders.

### macOS

`brew install node jq gitleaks` (git comes with the Xcode command line tools), and
Claude Code from its [setup page](https://code.claude.com/docs/en/setup). With
`nvm`, run `nvm use` in this folder and it picks the version from `.nvmrc`.

## How to use it, step by step

1. **Get a copy onto your machine** with git:
   ```bash
   git clone https://github.com/rpdavila/GreatPromptofChatBot.git
   ```
   On Windows, run it in PowerShell after the setup above. **Clone it, do not
   download it as a ZIP.** A ZIP does contain `.githooks/pre-commit` and
   `.githooks/pre-push` - they are tracked files - but it is not a git checkout,
   so `npm ci` cannot switch them on and they never run: no secret scan before a
   commit, no checks before a push. Seeing the files is not having the hooks.

   Starting a NEW project from the template rather than joining this one:
   ```bash
   git clone https://github.com/CyberstepsDE/VibeEngineering.git my-project
   ```
   One folder per project. Or press "Use this template" -> "Create a new
   repository" on that repository and clone yours.
2. **Open the folder in your AI coding agent.** The project's dependencies are
   installed by the agent, not typed by you.
3. **Type `/onboarding` the first time** - the agent walks you through the setup
   and the way of working, one step at a time. After that, **start every session
   with `/start`.** It installs the dependencies (`npm ci`, which also switches on
   the git hooks in `.githooks/`), reads `AGENTS.md`, checks that the project
   still runs, and reports what it found instead of guessing.
4. **Work.** Tell the agent in your own words what you want to build. It will
   interview you before writing code (`/grill-me` forces this when it does not
   happen on its own). Work lands on a branch, gets reviewed (next section), and
   merges into `main`: on your machine for a local project, through a pull
   request once the project is on GitHub.
5. **Online, only when you want it.** A local project needs no server and no
   staging. When you decide to put it online, the agent follows
   `docs/DEPLOYMENT.md`: you choose the host, and a project people rely on gets
   a staging environment before production.

`src/shared/` holds the contract every part builds against, described in
`docs/contract.md`; `src/gateway/` holds part B; `src/auditor/`
holds the auditor's event reader, policy loader, four checks and report
builder. `npm run dev` serves the
page and the two endpoints together (`vite.config.ts`), so the page reaches its
gateway over HTTP as it will on App Service. `infra/` holds the demo's Azure
resources as Terraform, so they can be destroyed when the demo is not running
and rebuilt when it is; its state lives in Azure, not in the repository, and
`infra/README.md` is the thing to read before running anything there.
`tests/hooks/` holds the tests for
the commit guard, the push hook, the verdict reader and the prose-only rule. `docs/LAB.md` is a worked example that builds an app stage by
stage and takes it online with GitHub and Vercel - a reference, not a plan for
this project.

## The review passes

Nothing merges here on the word of the mind that wrote it. Before a change
merges, it gets **two review passes**, each by a reviewer that did not write
the code:

1. **Logic** - does the change do the right thing, and what did the author not
   think to check.
2. **Security** - only holes: user input reaching a request or the page
   unescaped, a secret in code or config, data sent where the user did not ask,
   a public endpoint a stranger could abuse.

**A change that touches prose only gets the logic pass alone** - `WORK_LOG.md`,
`README.md`, and `.md` files under `docs/` or `rules/`, and nothing else. Those
files add no code path and no configuration, so the security pass has nothing of
its own to look for, and a secret pasted into prose is still caught by the hook
and the CI job that read every file whatever its type. They ARE read and obeyed,
which is why the logic pass is never waived and why the match is on `.md` rather
than on the folder - `docs/setup.ps1` would be a code path in a prose folder.
`scripts/prose-only.sh` decides it, and `AGENTS.md`, `.claude/`, `.github/`,
`.githooks/`, `scripts/` and `samples/` are deliberately not prose. See
`docs/adr/ADR-0003-security-pass-on-prose.md`.

Run them with `/cross-review` (the script `scripts/review.sh`), after committing and
before merging:

- **With both Claude Code and Codex**, the logic pass runs on the tool that did
  NOT write the change and the security pass runs on Codex (on Claude when Codex
  wrote it). A different model has
  different blind spots than the model that wrote the code - that independence is
  the value.
- **With only one tool**, both passes run on it. The record says `same-tool`
  when that tool also wrote the change, and `independent` when the author is
  `other` (a person or another agent), since neither pass ran on the author.
  With no CLI at all, open a fresh agent session on the branch and run
  `.claude/agents/reviewer.md`, then `.claude/agents/security-reviewer.md`.

The verdicts are stored for the exact commit, outside the repository files; a new
commit needs a new review. The script runs the branch's own checks on your machine,
so it is for your own work and your agents' work. A pull request from somebody you
do not trust is read on GitHub and checked by CI, never checked out locally: with
this repository's git hooks switched on, merely switching to a branch runs any
hook it carries.

Each pass that runs returns **SHIP** or **NO-SHIP** with findings; a waived
security pass is recorded as `SKIPPED`, never as a pass. NO-SHIP findings go
back to the author; the reviewer re-reads the fix. Both verdicts, and the reason
for any declined finding, go where the merge is recorded: the pull request, or
the merge commit message of a local project. Two more agents help but gate
nothing: `researcher.md` checks a fact against the live source before it gets
written down, and `ux-reviewer.md` walks a UI change as a person seeing the
screen for the first time.

## What is enforced, and what is convention

An instruction file is context, not a mechanism - an agent can drift past it.
Honesty about which rules have teeth:

| Rule | What actually holds it | Honest label |
| --- | --- | --- |
| No commit on `main` | `.claude/hooks/no-main-commit.sh` exits 2 | **Blocks, in Claude Code only.** Codex, Cursor and a human terminal never run it. It fails open on any parse error, by design. |
| No push to `main` | `.githooks/pre-push` | **Blocks, for every tool**, once `npm ci` has enabled the hooks - which needs a git checkout. A ZIP download ships the hook files but cannot enable them, so nothing runs. `git push --no-verify` skips it. |
| `npm run verify` green before a push | `.githooks/pre-push` | **Blocks** a red commit when it is your clean checkout. A local project never pushes, so there the agent runs `npm run verify` before each commit instead. When the pushed commit is another branch or the tree has uncommitted or untracked files, it prints NOT VERIFIED and lets the push through; CI runs the same check on the pull request. Same `--no-verify` caveat. |
| No secret in a commit | `.githooks/pre-commit` (gitleaks) and the CI `secrets` job | **Blocks locally only when gitleaks is installed**; otherwise it warns, and `git commit --no-verify` skips it. CI scans the whole history on every pull request - but a secret that reached GitHub is already exposed and must be replaced. |
| The review passes before merge | `scripts/review.sh` records verdicts; `.githooks/pre-push` checks them | **Warns only.** It never blocks. Merging unreviewed work is a choice you make, not something the tooling prevents. |
| `npm run verify` green on every change | `.github/workflows/ci.yml` runs it on every pull request | **Runs server-side and blocks.** `main` is protected: a pull request is required, `verify`, `windows`, `secrets` and `browser` must be green, the branch must be up to date, and one approving review is required. See `docs/adr/ADR-0001-branch-protection-on-main.md`. Admins can still override deliberately. |
| Load context before acting | SessionStart hook prints "run /start first" | **Reminds only.** |
| Think before changing anything | A short reminder on every message, in Claude Code (`settings.json`) and Codex (`.codex/hooks.json`) | **Reminds only.** Codex runs it after you trust the project's hooks once with `/hooks`. |
| No force push | `.claude/settings.json` denies `git push --force ...` | **Blocks in Claude Code**, for that spelling only. `--force-with-lease` (your own branch, after a rebase) stays allowed. |
| Everything else in `AGENTS.md` and `rules/` | The agent reading it | **Convention.** It binds by being read, which is why `AGENTS.md` is short. |

## A finished example

This repository has no `example` branch. The template it came from does: a small,
complete phishing-report triage queue built through this exact workflow. Look
there to see what a finished change, reviewed and passing every check, looks
like, in a separate clone:

```bash
git clone -b example https://github.com/CyberstepsDE/VibeEngineering.git example-app
cd example-app && npm ci && npm run verify
```

## License

[MIT](LICENSE). Use it, fork it, teach with it.
