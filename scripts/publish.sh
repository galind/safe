#!/usr/bin/env bash
# Publish the two native images from this run. No rebuild or emulation here.
set -euo pipefail
image=${1:?expected a registry image name}
version=$(jq -er .version package.json)
fail() { echo "$*" >&2; exit 1; }

number='(0|[1-9][0-9]*)'
stable="^v${number}[.]${number}[.]${number}$"
[[ $GITHUB_REF_NAME =~ $stable && $GITHUB_REF_NAME == "v$version" ]] ||
  fail "Expected a stable tag matching package.json (v$version)"
jq -e --arg v "$version" '.version == $v and .packages[""].version == $v' package-lock.json >/dev/null ||
  fail "Update both versions in package-lock.json"
newest=$(git tag --merged HEAD --sort=-version:refname | grep -E "$stable" | sed -n '1p')
[[ $newest == "$GITHUB_REF_NAME" ]] || fail "Refusing to move latest back from $newest"

# Check both archives before writing anything to the registry.
for arch in amd64 arm64; do
  docker load -i "images/$arch.tar"
  docker image inspect "safe-watch:$arch" | jq -e \
    --arg arch "$arch" --arg revision "$GITHUB_SHA" --arg version "$version" '
      .[0] | .Os == "linux" and .Architecture == $arch and
      .Config.Labels["org.opencontainers.image.revision"] == $revision and
      .Config.Labels["org.opencontainers.image.version"] == $version' >/dev/null ||
    fail "Wrong platform, commit or version in $arch.tar"
done

# Assemble by digest so a change to a staging tag cannot change the release.
refs=()
for arch in amd64 arm64; do
  ref="$image:sha-$GITHUB_SHA-$arch"
  docker tag "safe-watch:$arch" "$ref"
  result=$(docker push --platform "linux/$arch" "$ref")
  [[ $result =~ digest:\ (sha256:[0-9a-f]{64}) ]] || fail "Missing push digest for $arch"
  refs+=("$image@${BASH_REMATCH[1]}")
done

inspect() { docker buildx imagetools inspect --raw "$image:$1"; }
if ! inspect "$version" > index.json 2> lookup.err; then
  grep -Fq "$image:$version: not found" lookup.err || { cat lookup.err >&2; exit 1; }
  docker buildx imagetools create -t "$image:$version" "${refs[@]}"
  inspect "$version" > index.json
fi

# An existing version can be promoted again only if both digests still match.
jq -e --arg amd "${refs[0]#*@}" --arg arm "${refs[1]#*@}" '
  [.manifests[]? | [.platform.os, .platform.architecture, .digest]] | sort ==
  [["linux", "amd64", $amd], ["linux", "arm64", $arm]]' index.json >/dev/null ||
  fail "Version $version does not match the two tested images"
digest="sha256:$(shasum -a 256 index.json | cut -d' ' -f1)"
docker pull "$image@$digest"
docker buildx imagetools create -t "$image:latest" "$image@$digest"
inspect latest | cmp - index.json
printf 'Published %s:%s and latest from %s\n\n%s@%s\n' \
  "$image" "$version" "$GITHUB_SHA" "$image" "$digest" >> "$GITHUB_STEP_SUMMARY"
