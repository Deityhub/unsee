#!/bin/sh
# Self-check for next-version.sh: builds throwaway git repos and asserts the versions it picks.
set -e
script="$(cd "$(dirname "$0")" && pwd)/next-version.sh"
fails=0

# check <expected> <description>: run next-version.sh in the current temp repo
check() {
  got=$(sh scripts/next-version.sh)
  if [ "$got" = "$1" ]; then echo "ok    $2 -> '${got}'"; else echo "FAIL  $2: expected '$1', got '$got'"; fails=$((fails + 1)); fi
}

# repo <manifest version>: fresh repo in a temp dir with one commit
repo() {
  dir=$(mktemp -d)
  cd "$dir"
  git init -q
  git config user.email dev@deityhub.com
  git config user.name dev
  mkdir scripts
  cp "$script" scripts/
  printf '{ "version": "%s" }\n' "$1" > manifest.json
  git add . && git commit -qm "Initial"
}
commit() { git commit -q --allow-empty -m "$1"; }

repo 0.1.0
check 0.1.0 "no tags yet uses manifest version"
git tag v0.1.0
check "" "HEAD already tagged releases nothing"
commit "fix: typo";                 check 0.1.1 "fix bumps patch"
commit "Merge pull request #2";     check 0.1.1 "non-conventional message bumps patch"
commit "feat(popup): add switch";   check 0.2.0 "feat bumps minor"
commit "feat!: new storage format"; check 1.0.0 "! bumps major"

repo 0.1.0
git tag v0.4.2
commit "chore: tidy
BREAKING CHANGE: settings reset"
check 1.0.0 "BREAKING CHANGE in body bumps major"

repo 2.0.0
git tag v1.3.0
commit "fix: thing"
check 2.0.0 "higher manifest version wins"

[ "$fails" -eq 0 ] && echo "All next-version checks passed." || { echo "$fails check(s) failed."; exit 1; }
