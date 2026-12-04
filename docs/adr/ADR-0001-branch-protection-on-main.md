# ADR-0001: Branch protection on main requires four checks and one approving review

- **Status:** accepted
- **Date:** 2026-12-04
- **Decided by:** the repository owner, during the first session

## Context

This project is on GitHub and **more than one account holds push access**.
When this was decided, three did: `rpdavila` (admin), `alexap120` and
`ChikiCharlie`; `e-Itohan` was added the same day, at 13:43:59Z. Verified with
`gh api repos/<owner>/<repo>/collaborators`, not assumed - and a roster is a
fact that drifts, so read it rather than quoting this paragraph. There is no
`CODEOWNERS` file, so nothing routes a review to a particular person.

Before this ruling, `main` had no protection rule at all: the four CI jobs were
visible signals, and a red or unreviewed pull request could still be merged by
any of the three.

The template is honest that two of its gates only warn. `/cross-review` records
two SHIP verdicts and `.githooks/pre-push` warns when they are missing, but it
never refuses. `.claude/hooks/no-main-commit.sh` blocks only in Claude Code,
and no other tool runs it. The two git hooks are skippable with `--no-verify`
(the Claude Code hook is not: `--no-verify` does not reach it), and they only
exist in a clone where somebody ran `npm ci`. A ZIP download ships the hook
files but is not a git checkout, so they can never be switched on.

So the question was which gates become server-side rules that no laptop can
skip, and which stay habits.

## Decision

`main` is protected with:

- **Required status checks**: `verify`, `windows`, `secrets`, `browser`, with
  `strict: true` so a branch must be up to date with `main` before it merges.
- **Pull request required**, with **`required_approving_review_count: 1`** and
  `dismiss_stale_reviews: true`.
- **`enforce_admins: false`.**
- **No force pushes, no deletions.**

The agent's two review passes stay as they are: a habit enforced by
`/cross-review` and a warning, never by GitHub.

## Alternatives considered

- **Zero required approvals.** Rejected. An earlier draft of this ADR chose it,
  reasoning that a solo owner cannot approve their own pull request and would be
  locked out. That reasoning was built on an unchecked premise: the repository
  is not solo. With three collaborators, a human approval is available, and it
  is the one part of "two minds before a merge" that GitHub can actually
  enforce.
- **`enforce_admins: true`.** Rejected: when CI itself is what is broken, an
  admin override is the only way to repair `main` without a passing pull
  request. A wall with no door is a trap, not a safeguard. The cost is that
  `rpdavila` can bypass every rule here deliberately.
- **Make two SHIP verdicts a required check.** Rejected: GitHub cannot tell a
  real review from a rubber stamp, and review evidence never leaves the machine
  that produced it (`.git/review-evidence/<sha>/` is inside `.git`, never
  pushed). A gate that can be satisfied without thinking is worse than an honest
  warning.
- **Add a `CODEOWNERS` file.** Not decided here. Worth revisiting once the team
  has areas of ownership; with a team this size and no application yet, it would
  route reviews that have nowhere to go.

## Consequences

- Every change, however small, goes through a branch and a pull request. That
  includes writing `WORK_LOG.md`.
- **Nobody merges their own work unreviewed.** GitHub does not accept a
  self-approval, so each person needs one of the others on every pull
  request. This is the intended cost, and it is a real one: a one-line fix at
  an awkward hour waits for somebody else to wake up.
- A red CI run blocks the merge button. A branch behind `main` must be updated
  first.
- `main` cannot be force-pushed or deleted.
- `dismiss_stale_reviews: true` means a new push to a reviewed branch drops the
  approval. That is deliberate: an approval is of a commit, not of a person's
  intentions, which is the same reason `/cross-review` verdicts are keyed to a
  SHA.
- The protection is a strong guardrail, not a wall: `enforce_admins` is false,
  so the admin can override deliberately.
- The rule lives in GitHub repository settings, not in a tracked file, so it is
  invisible to anyone reading the repository alone. This ADR is the only record
  of it inside the repository, and the only place that says why.
- An agent's two review passes do not satisfy this rule and are not meant to.
  They check the code; the approval is a person taking responsibility for the
  merge.

## Verification

Applied with `gh api -X PUT repos/<owner>/<repo>/branches/main/protection` and
read back from the API. The read-back confirms what is **stored**; nobody has
observed GitHub refuse a push or a merge, which would mean bypassing the local
pre-push hook with `--no-verify` to test it.
