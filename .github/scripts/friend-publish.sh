#!/usr/bin/env bash
# The part of friend-updates.yml that writes to GitHub: a pull request for a clean merge, an issue for a clash.
# Once per commit of theirs: a pull request or issue that was closed is not opened again.
# Usage: friend-publish.sh <body.md>, with STATUS, BRANCH, TITLE and COMMIT from friend-merge.mjs
set -euo pipefail
body="$1"
marker="<!-- friend-update: $BRANCH -->"
echo "$marker" >> "$body"

# Only what this workflow opened counts: anyone can open an issue or a pull request in a public repo.
issues="$(gh issue list --state all --limit 200 --app github-actions --json number,url,state,body)"
there="$(gh pr list --state all --head "$BRANCH" --json url,isCrossRepository --jq '.[] | select(.isCrossRepository | not) | .url')
$(jq -r --arg m "$marker" '.[] | select(.body | contains($m)) | .url' <<< "$issues")"
if [ -n "${there//[[:space:]]/}" ]; then
  echo "Already there:" $there
  exit 0
fi
open_issue="$(jq -r '[.[] | select(.state == "OPEN" and (.body | contains("<!-- friend-update: ")))][0].number // empty' <<< "$issues")"

# One issue at a time: a newer clash goes into the one that is still open.
issue() {
  if [ -n "$open_issue" ]; then
    gh issue edit "$open_issue" --title "$1" --body-file "$body"
    gh issue comment "$open_issue" --body "New commits on their side: this now describes $BRANCH."
  else
    gh issue create --title "$1" --body-file "$body"
  fi
}
reason() { { echo "**$1**"; echo; cat "$body"; } > "$body.new" && mv "$body.new" "$body"; }

if [ "$STATUS" != clean ]; then
  issue "$TITLE"
  exit 0
fi

# Anything else that goes wrong stops here, and the next run tries again.
log="$(mktemp)"
if ! git push --force origin "$COMMIT:refs/heads/$BRANCH" 2>&1 | tee "$log"; then
  # GitHub doesn't let a workflow push commits that change workflow files.
  grep -q 'workflows. permission' "$log" || exit 1
  reason "This merges cleanly, but their commits change workflow files, and GitHub doesn't let a workflow push those. Start the merge by hand: \`node .github/scripts/friend-merge.mjs --theirs ${BRANCH#friend/} --checkout\` after fetching their main."
  issue "$TITLE"
  exit 0
fi

# The checks before the pull request: once that is there, this commit isn't looked at again.
gh workflow run build.yml --ref "$BRANCH"
gh api "repos/$GH_REPO/statuses/$COMMIT" --silent -f state=pending -f context='Build (tests, Windows, Linux, CachyOS)' \
  -f description='Running' -f target_url="https://github.com/$GH_REPO/actions/workflows/build.yml?query=branch%3A${BRANCH/\//%2F}"

[ -z "$open_issue" ] || printf '\nCloses #%s\n' "$open_issue" >> "$body"
if ! url="$(gh pr create --base main --head "$BRANCH" --title "$TITLE" --body-file "$body" 2> "$log")"; then
  cat "$log"
  grep -q 'not permitted to create' "$log" || exit 1
  reason "The branch is ready, but the workflow may not open pull requests. [Open it by hand](https://github.com/$GH_REPO/compare/main...$BRANCH?expand=1), or allow it in Settings → Actions → General → Allow GitHub Actions to create and approve pull requests."
  issue "$TITLE"
  exit 0
fi
echo "$url"

# The new pull request has everything the older ones have. Close those, unless someone added commits to them.
gh pr list --state open --limit 100 --json number,headRefName,isCrossRepository \
  --jq '.[] | select((.isCrossRepository | not) and (.headRefName | startswith("friend/"))) | "\(.number) \(.headRefName)"' |
  while read -r number head; do
    if [ "$head" != "$BRANCH" ] && [ "$(git log -1 --format=%ce "origin/$head")" = "$(git config user.email)" ]; then
      gh pr close "$number" --comment "Replaced by $url, which has these commits and newer ones."
    fi
  done
