#!/usr/bin/env bash
# Run in a full checkout of main. Only the unprefixed version goes to stdout.
set -euo pipefail
export LC_ALL=C

fail() { echo "$*" >&2; exit 1; }

number='(0|[1-9][0-9]*)'
stable="^v${number}[.]${number}[.]${number}$"
valid_tag() {
  # The image tag (without the leading v) can be at most 128 characters.
  [[ $1 =~ $stable && ${#1} -le 129 ]]
}

tag=${GITHUB_REF_NAME:-}
[[ ${GITHUB_REF_TYPE:-} == tag ]] || fail 'Releases require a Git tag.'
valid_tag "$tag" || fail 'Expected vX.Y.Z with three decimal integers, no leading zeros or suffixes, and at most 128 characters after v.'
[[ $(git rev-parse HEAD) == "$GITHUB_SHA" ]] || fail 'The release must point to the tip of main.'
[[ $(git rev-parse --verify "refs/tags/$tag^{commit}") == "$GITHUB_SHA" ]] ||
  fail 'The release tag no longer points to the triggering commit.'

# Ignore malformed and prerelease tags when deciding whether latest can advance.
tags=$(git tag --merged HEAD --sort=-version:refname)
while IFS= read -r candidate; do
  valid_tag "$candidate" || continue
  [[ $candidate == "$tag" ]] || fail "Refusing to move latest back from $candidate"
  printf '%s\n' "${tag#v}"
  exit 0
done <<< "$tags"
fail 'No stable release tag found on main.'
