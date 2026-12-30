#!/usr/bin/env bash
# sign.sh <folder>: signs the binary and every plugin in the portable folder with the
# Developer ID and has Apple notarize them. MAC_SIGN_IDENTITY, NOTARY_KEY, NOTARY_KEY_ID and
# NOTARY_ISSUER come from `.github/actions/macos-signing`.
#
# Apple's ticket can be stapled to an .app, a .dmg or a .pkg, not to a bare binary: Gatekeeper
# asks Apple for it at the first start, so that one needs a connection.
set -euo pipefail

folder="$1"
here="$(cd "$(dirname "$0")" && pwd)"
sign=(codesign --force --options runtime --timestamp --sign "$MAC_SIGN_IDENTITY")

# From the inside out: what is loaded first, then what loads it.
find "$folder/plugins" -name '*.dylib' -print0 | while IFS= read -r -d '' plugin; do
  "${sign[@]}" "$plugin"
done
# Plugins somebody else built (plugins/user/) are signed by them or not at all. The hardened
# runtime, which notarizing asks for, would refuse to load them; the entitlement allows it. The
# file itself has no comment: macOS may refuse a program signed with one.
"${sign[@]}" --entitlements "$here/entitlements.plist" "$folder/aperio"
find "$folder" \( -name '*.dylib' -o -name aperio \) -type f -print0 |
  xargs -0 -n 1 codesign --verify --strict --verbose=2

zip="$RUNNER_TEMP/notarize.zip"
ditto -c -k --keepParent "$folder" "$zip"
# notarytool succeeds as soon as Apple has looked at it, whatever it found: the status tells.
answer="$(xcrun notarytool submit "$zip" --key "$NOTARY_KEY" --key-id "$NOTARY_KEY_ID" \
  --issuer "$NOTARY_ISSUER" --wait --output-format json)"
rm -f "$zip"
of() { printf '%s' "$answer" | /usr/bin/python3 -c "import json,sys; print(json.load(sys.stdin).get('$1',''))"; }
if [ "$(of status)" != Accepted ]; then
  echo "::error::Apple did not notarize this build ($(of status)). Its reasons follow." >&2
  xcrun notarytool log "$(of id)" --key "$NOTARY_KEY" --key-id "$NOTARY_KEY_ID" \
    --issuer "$NOTARY_ISSUER" >&2 || true
  exit 1
fi
echo "notarized: $(of id)"
