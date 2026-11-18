#!/bin/sh
# Prints the next release version, worked out from git tags and commit messages.
#
#   - No release tag yet: the version in manifest.json (1.0.0 for the first release).
#   - Otherwise bump the last tag (vX.Y.Z) based on commits since it (Conventional Commits):
#       "feat!: ..." / "fix(x)!: ..." / "BREAKING CHANGE" in the body  -> major
#       "feat: ..." / "feat(scope): ..."                                -> minor
#       anything else                                                   -> patch
#   - manifest.json can force a jump: if its version is higher, it wins
#     (e.g. set "version": "1.0.0" in a PR to release 1.0.0).
#
# Prints nothing when HEAD is already tagged, so re-running the pipeline doesn't release twice.
set -e
cd "$(dirname "$0")/.."

[ -n "$(git tag --points-at HEAD --list 'v[0-9]*')" ] && exit 0

manifest=$(node -p "require('./manifest.json').version")
last=$(git describe --tags --abbrev=0 --match 'v[0-9]*' 2>/dev/null || true)
if [ -z "$last" ]; then
  echo "$manifest"
  exit 0
fi

log=$(git log "$last..HEAD" --format='%s%n%b')
IFS=. read -r major minor patch <<EOF
${last#v}
EOF

if printf '%s\n' "$log" | grep -qE '^[a-z]+(\([^)]*\))?!:|BREAKING[ -]CHANGE'; then
  next="$((major + 1)).0.0"
elif printf '%s\n' "$log" | grep -qE '^feat(\([^)]*\))?:'; then
  next="$major.$((minor + 1)).0"
else
  next="$major.$minor.$((patch + 1))"
fi

printf '%s\n%s\n' "$next" "$manifest" | sort -V | tail -1
