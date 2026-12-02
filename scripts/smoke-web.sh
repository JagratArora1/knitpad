#!/usr/bin/env bash
# Smoke-check a deployed knitpad web build: the page, the SPA fallback, the service worker files,
# cache headers and security headers. Exits non-zero if any check fails.
#
# Usage: bash scripts/smoke-web.sh https://knitpad.vercel.app
# Used by the production deploy job in .github/workflows/ci.yml; safe to run by hand.
set -uo pipefail

base="${1:?usage: smoke-web.sh <base-url>}"
base="${base%/}"
failures=0
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

# fetch <path>: saves headers and body of the response, prints the HTTP status ("000" on network failure).
fetch() {
  curl -sS --retry 3 --retry-all-errors --retry-delay 5 --max-time 30 \
    -D "$tmp/headers" -o "$tmp/body" -w '%{http_code}' "$base$1" || true
}

pass() { echo "ok    $*"; }
fail() {
  echo "FAIL  $*"
  failures=$((failures + 1))
}

# expect_status <path> <status>: fetches the path; later expectations read this response.
expect_status() {
  local status
  status="$(fetch "$1")"
  if [ "$status" = "$2" ]; then pass "$1 -> $status"; else fail "$1 -> $status, expected $2"; fi
}

# expect_header <path> <header> <substring>: checks the last fetched response's header.
expect_header() {
  if grep -i "^$2:" "$tmp/headers" | grep -qiF -- "$3"; then
    pass "$1 $2 contains \"$3\""
  else
    fail "$1 $2 does not contain \"$3\""
  fi
}

# expect_body <path> <substring>: checks the last fetched response's body.
expect_body() {
  if grep -qF -- "$2" "$tmp/body"; then pass "$1 body contains \"$2\""; else fail "$1 body lacks \"$2\""; fi
}

# expect_no_body <path> <substring>: checks the last fetched response's body does not contain it.
expect_no_body() {
  if grep -qF -- "$2" "$tmp/body"; then fail "$1 body contains \"$2\""; else pass "$1 body lacks \"$2\""; fi
}

echo "Smoke-checking $base"

expect_status / 200
expect_body / '<div id="root"></div>'
expect_body / 'rel="manifest"'
expect_header / content-security-policy "script-src 'self'"
expect_header / referrer-policy no-referrer
expect_header / permissions-policy 'camera=()'
expect_header / x-content-type-options nosniff
expect_header / x-frame-options DENY
asset="$(grep -o '/assets/index-[A-Za-z0-9_-]*\.js' "$tmp/body" | head -n 1)"

# Client-side routes fall back to index.html; missing files stay 404 instead of returning HTML.
expect_status /w/smoke-check/n/smoke-check 200
expect_body /w/smoke-check/n/smoke-check '<div id="root"></div>'
expect_status /assets/does-not-exist.js 404

# Hashed assets are immutable.
if [ -n "$asset" ]; then
  expect_status "$asset" 200
  # The end-to-end test hook (D44) never ships: neither its global nor its chunk's name.
  expect_no_body "$asset" '__knitpad'
  expect_no_body "$asset" 'knitpad-test-hook'
  expect_header "$asset" cache-control immutable
else
  fail "/ does not reference a hashed /assets/index-*.js bundle"
fi

# Service worker files must always revalidate, or clients would be stuck on an old app version.
expect_status /sw.js 200
expect_header /sw.js content-type javascript
expect_header /sw.js cache-control max-age=0
workbox="$(grep -o 'workbox-[A-Za-z0-9_-]*' "$tmp/body" | head -n 1)"
if [ -n "$workbox" ]; then
  expect_status "/$workbox.js" 200
  expect_header "/$workbox.js" cache-control max-age=0
else
  fail "/sw.js does not reference a workbox-*.js runtime"
fi
# The app registers the service worker from its bundle (virtual:pwa-register/react), so there
# is no /registerSW.js. The PNG icons are part of the manifest.
expect_status /pwa-192x192.png 200
expect_status /maskable-icon-512x512.png 200
expect_status /manifest.webmanifest 200
expect_header /manifest.webmanifest content-type application/manifest+json
expect_header /manifest.webmanifest cache-control max-age=0
expect_body /manifest.webmanifest '"display":"standalone"'

if [ "$failures" -gt 0 ]; then
  echo "$failures check(s) failed"
  exit 1
fi
echo "All checks passed"
