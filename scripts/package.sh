#!/bin/sh
# Produce self-contained archives on a multi-platform Docker builder, without a registry.
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p packages
docker buildx build --platform linux/amd64,linux/arm64 --provenance=false --load -t safe-watch:local .
sed '/^    build: /d' compose.yaml > "$tmp/compose.yaml"
cp docs/INSTALL.md "$tmp/"
for arch in amd64 arm64; do
  docker image save --platform "linux/$arch" -o "$tmp/image.tar" safe-watch:local
  COPYFILE_DISABLE=1 tar -C "$tmp" -czf "$tmp/safe-linux-$arch.tar.gz" image.tar compose.yaml INSTALL.md
  mv "$tmp/safe-linux-$arch.tar.gz" packages/
done
