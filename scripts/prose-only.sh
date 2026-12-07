#!/bin/sh
# Does the diff between two commits touch prose only?
#
#   scripts/prose-only.sh <base-sha> <head-sha>
#
# Exits 0 when every changed path is prose, 1 otherwise. This is the ONE place
# the question is answered; scripts/review.sh asks it and nobody else decides
# it again.
#
# Why prose is different: the security pass looks for input reaching a request
# or the page unescaped, a secret in code or config, data sent where the user
# did not ask, and a public endpoint a stranger could abuse
# (.claude/agents/security-reviewer.md). A Markdown file under docs/ or rules/,
# or WORK_LOG.md or README.md, introduces no code path and no configuration, so
# it can introduce none of those. The logic pass still runs: prose makes claims,
# and a false claim is what that pass is for.
#
# The one hole this leaves is a secret pasted into prose, and it is already
# covered by a mechanism that reads every file whatever its type:
# .githooks/pre-commit (gitleaks) and the CI `secrets` job.
#
# The patterns match `.md` ONLY, not whole directories. `docs/*` would waive
# docs/lab-setup.ps1 and docs/ci-extra.yml, which are a code path and a
# configuration file sitting in a prose folder - the decision was about prose,
# not about a location.
#
# Deliberately NOT prose: AGENTS.md, .claude/, .github/, .githooks/, scripts/
# and samples/. They are instructions, configuration or data that something
# executes or trusts, however much they read like text.
#
# An empty diff is not prose-only: there is nothing to judge, so nothing is
# waived. Fixtures: tests/hooks/review-gates.test.ts.
set -eu

usage='Usage: scripts/prose-only.sh <base-sha> <head-sha>'
base=${1:?$usage}
head=${2:?$usage}

# Three dots, so the question is asked of exactly the diff the reviewers read
# (scripts/review.sh builds their prompt from "$base_sha...$head_sha").
#
# --no-renames because `git diff --name-only` prints ONLY the destination of a
# detected rename (verified on git 2.55: `git mv a.sh docs/a.md` prints just
# docs/a.md). Without it, moving a script into docs/ as Markdown reads as prose
# while the diff deletes the script.
paths=$(git diff --no-renames --name-only "$base...$head")
[ -n "$paths" ] || exit 1

status=0
while IFS= read -r path; do
  case "$path" in
    WORK_LOG.md | README.md | docs/*.md | rules/*.md) ;;
    *) status=1 ;;
  esac
done <<PATHS
$paths
PATHS
exit "$status"
