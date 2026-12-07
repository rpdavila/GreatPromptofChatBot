# ADR-0003: A prose-only diff gets the logic pass, not the security pass

- **Status:** accepted
- **Date:** 2026-12-07
- **Decided by:** the repository owner, in a session with Claude Code

## Context

`AGENTS.md` section 3 required two review passes on every change, with no
exception for what the change touched. The owner asked whether the rules could
be changed so review takes less time.

What review actually costs here, measured from the file timestamps of the
fifteen rounds recorded under `.git/review-evidence/<sha>/` on 2026-12-04:

| Step | Where | Typical |
| --- | --- | --- |
| `npm run verify` | `scripts/review.sh` | about 1 minute |
| Logic pass | `scripts/review.sh` | 4 to 8 minutes |
| Security pass | `scripts/review.sh` | 1 to 2.5 minutes |

So a round is 6 to 10 minutes, and the logic pass dominates it. A single
`WORK_LOG.md` edit cost three rounds on 2026-12-04 (`86e6e50`, `b3db463`,
`f9f0ba9`), because every fix is a new commit and a new commit has no evidence.

Four changes were put to the owner: review once on the commit being merged
rather than after every fix; run the two passes in parallel; drop the
`npm run verify` re-run inside `scripts/review.sh`; and waive the security pass
on prose. The owner chose the last one, having been told it saves the least of
the four and is the only one that removes a gate.

## Decision

When the diff between the review base and HEAD touches **only** `WORK_LOG.md`,
`README.md`, or a `.md` file under `docs/` or `rules/`, the security pass does
not run. `scripts/prose-only.sh` is the one place that answers the question;
`scripts/review.sh` asks it and records `security_tool: none` and
`security_verdict: SKIPPED` in the manifest.

**The match is on `.md`, not on the folder.** A shell `case` glob `*` matches
`/`, so `docs/*` would have waived `docs/lab-setup.ps1` and `docs/ci-extra.yml`
too - a code path and a configuration file sitting in a prose folder. The
decision is about prose, and the first draft enforced a location instead. The
narrower patterns change the verdict for no path in the tree as it stands.

**Rename detection is turned off.** `git diff --name-only` prints only the
destination of a detected rename, verified on git 2.55: `git mv a.sh docs/a.md`
prints just `docs/a.md`. Without `--no-renames`, moving a script into `docs/`
as Markdown would read as prose while the diff deletes the script.

The logic pass always runs. Prose makes claims, and a false claim is exactly
what that pass is for: two of the three rounds on 2026-12-04 were spent on
false claims in a work-log entry, not on code.

These are deliberately **not** prose, however much they read like text, because
something executes or obeys them: `AGENTS.md`, `.claude/`, `.github/`,
`.githooks/`, `scripts/`, `samples/`, and every file not named above.

**`rules/` and `docs/adr/` are obeyed too, and are on the list anyway.**
`AGENTS.md` sends an agent to a rule file eight times and tells it to follow a
settled ADR before changing what it governs. Both review passes raised this: by
the test used to exclude `.claude/`, they belong outside. The owner kept them in
with the trade visible. What makes that defensible is narrow and worth stating:
the logic pass still reads every prose diff, and a rule quietly weakened is a
false claim, which is exactly what that pass is for; gitleaks and the CI
`secrets` job read every file whatever its type; and the security pass has no
test of its own for "this sentence now permits something it should not". If that
stops being true, take them off the list.

An empty diff is not prose-only. There is nothing to judge, so nothing is
waived.

## Why this is safe, and where it is not

The security pass looks for input reaching a request or the page unescaped, a
secret in code or config, data sent where the user did not ask, and a public
endpoint a stranger could abuse (`.claude/agents/security-reviewer.md`). A
change to `WORK_LOG.md`, `README.md`, `docs/` or `rules/` adds no code path and
no configuration, so it can introduce none of them.

The one hole is a secret pasted into prose. It is covered by a mechanism that
already exists and reads every file whatever its type: `.githooks/pre-commit`
(gitleaks, when installed) and the CI `secrets` job, which scans the whole
history on every pull request. Nothing was added for it.

Honest limits:

- **The saving is small.** 1 to 2.5 minutes of a 6 to 10 minute round, and only
  on prose changes. It does nothing for the cost that dominates, which is the
  logic pass, and nothing for the three-rounds-per-change pattern.
- **This is a weakening.** A gate that used to run on everything now runs on
  less. It is recorded here so that is a decision and not a drift.
- **Nobody has yet observed `SKIPPED` end to end.** The path is covered by
  `tests/hooks/review-gates.test.ts`, which tests `scripts/prose-only.sh`
  directly; a full `scripts/review.sh` run on a prose branch has not been made,
  because Codex is still not on PATH and not logged in (`WORK_LOG.md`).
- **A narrow base still narrows the review.** `scripts/review.sh` accepts any
  ancestor as the base, so a branch holding code and prose, reviewed against
  `HEAD~1`, can show a prose-only diff. This predates the change - a narrow base
  always narrowed what both passes read - but `SKIPPED` makes it cheaper, and
  `scripts/check-reviews.sh` has the `base_sha` it would need to notice.
  Declined for now as pre-existing, and recorded here so it is a decision.

## Alternatives considered

- **Review once per change instead of after every fix.** The largest saving by
  far: three rounds become one. Not chosen now, and still available.
- **Run the two passes in parallel.** Saves the same 1 to 2.5 minutes without
  removing any gate, and needs no rule change. Not chosen; also still available.
- **Drop the `npm run verify` re-run in `scripts/review.sh`.** Saves about a
  minute and costs the recorded `gate.txt` evidence that the tested tree was the
  reviewed commit. Rejected as the worst trade of the four.
- **Waive the security pass on every `.md` file.** Rejected: `AGENTS.md`,
  `.claude/agents/*.md` and `.claude/skills/*/SKILL.md` are Markdown that an
  agent obeys. A change to them is a change to behaviour.

## Consequences

- `scripts/check-reviews.sh` treats logic SHIP plus security SKIPPED as
  reviewed, and says which it saw rather than printing the same line for both.
- **`docs/adr/ADR-0001-branch-protection-on-main.md` is amended in passing.** Its
  ruling on branch protection stands untouched, but where it describes the agent
  review it says `/cross-review` "records two SHIP verdicts" and speaks of "two
  review passes" without qualification. That is the pre-change rule. ADR-0001 is
  dated history and is not edited; a reader who opens it alone should come here.
- The path list lives in `scripts/prose-only.sh`. Adding a pattern to it widens
  the waiver, so it is a change that needs its own review and a note here. The
  list is also written out in prose in `AGENTS.md`, `README.md`, the
  cross-review skill and here, so widening it means editing five places.
- New prose directories (an archive split of `WORK_LOG.md`, for instance) are
  NOT prose until they are added to that list. They will get both passes, which
  is the safe direction to be wrong in.
