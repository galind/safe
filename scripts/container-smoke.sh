#!/bin/sh
# Exercise Compose, persistence and restore only in disposable projects.
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
project="safe-check-$(basename "$tmp" | tr -dc '[:alnum:]' | tr '[:upper:]' '[:lower:]')"
export SAFE_PORT=0 SAFE_BIND=127.0.0.1 APP_ORIGIN=''
stack() { docker compose --env-file /dev/null -f compose.yaml -p "$project" "$@"; }
restored() { docker compose --env-file /dev/null -f compose.yaml -p "$project-copy" "$@"; }
cleanup() {
  stack down -v
  restored down -v
  if [ "${SKIP_BUILD:-0}" != 1 ]; then docker image rm "safe-watch:$project" >/dev/null || true; fi
  rm -rf "$tmp"
}
trap cleanup EXIT
if [ "${SKIP_BUILD:-0}" != 1 ]; then
  export SAFE_IMAGE="safe-watch:$project"
  docker build --quiet --tag "$SAFE_IMAGE" .
fi
stack up -d --no-build --wait --wait-timeout 70
test "$(stack exec -T safe id -u)" != 0
url=http://$(stack port safe 3000)
curl -fsS "$url/" | grep -q '<title>Safe'
curl -fsS "$url/api/watches" | grep -q '^\[\]$'
watch=$(curl -fsS -H 'Content-Type: application/json' --data '{"brand":"Test","model":"Reference"}' "$url/api/watches" | node -p "JSON.parse(require('node:fs').readFileSync(0)).id")
photo=$(curl -fsS -H 'Content-Type: image/webp' -H 'If-Match: 1' --data-binary @tests/fixtures/first-watch.webp "$url/api/watches/$watch/photos" | node -p "JSON.parse(require('node:fs').readFileSync(0)).photos[0]")
curl -fsS "$url/api/photos/$photo" > "$tmp/photo.webp"
test -s "$tmp/photo.webp"
stack stop safe
stack run --rm --no-deps -T safe tar -C /data -cf - . > "$tmp/archive.tar"
stack up -d --no-build --force-recreate --wait --wait-timeout 70
url=http://$(stack port safe 3000)
curl -fsS "$url/api/watches" | grep -q "$watch"
restored run --rm --no-deps -T safe tar -C /data -xf - < "$tmp/archive.tar"
restored up -d --no-build --wait --wait-timeout 70
backup=http://$(restored port safe 3000)
curl -fsS "$backup/api/watches" | grep -q "$watch"
curl -fsS "$backup/api/photos/$photo" > "$tmp/restore.webp"
cmp "$tmp/photo.webp" "$tmp/restore.webp"
echo 'Verified non-root service, photo upload, volume persistence, backup and byte-for-byte restore.'
