#!/usr/bin/env bash
# Commit the files in <folder> to the "backups" branch, only if they changed.
set -euo pipefail
data="$1"
[ -f "$data/games.json" ] || { echo "Nothing to save."; exit 0; }

tree="$(mktemp -d)/backups"
if git ls-remote --exit-code --heads origin backups > /dev/null; then
    git fetch --depth=1 origin backups
    git worktree add --detach "$tree" FETCH_HEAD
else
    git worktree add --detach --no-checkout "$tree"
    git -C "$tree" checkout --orphan backups-new
    git -C "$tree" rm -rf --cached --quiet . || true
fi

cp "$data"/*.json "$tree/"
cd "$tree"
git add games.json scripts.json
if git diff --cached --quiet; then
    echo "No changes since the last backup."
    exit 0
fi
git -c user.name="github-actions[bot]" \
    -c user.email="41898282+github-actions[bot]@users.noreply.github.com" \
    commit --quiet -m "Backup $(date -u +%F)"
git push origin HEAD:refs/heads/backups
