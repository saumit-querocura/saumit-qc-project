#!/usr/bin/env bash
set -euo pipefail
arch="${1:?use arm64 or x64}"
case "$arch" in
  arm64) machine=arm64 ;;
  x64) machine=x86_64 ;;
  *) exit 2 ;;
esac
mode="${2:-qa}"
[[ "$(uname -m)" = "$machine" ]]
version="$(node -p 'require("./desktop/package.json").version')"
image="$PWD/desktop/release/Agram-mac-$version-$arch.dmg"
[[ -s "$image" ]]
hdiutil verify "$image"
work="$(mktemp -d)"
mountpoint="$work/volume"
trap 'hdiutil detach "$mountpoint" -quiet >/dev/null 2>&1 || true; rmdir "$mountpoint" "$work" 2>/dev/null || true' EXIT
mkdir "$mountpoint"
hdiutil attach "$image" -readonly -nobrowse -mountpoint "$mountpoint" -quiet
app="$mountpoint/Agram.app"
plist="$app/Contents/Info.plist"
bin="$app/Contents/MacOS/$(/usr/libexec/PlistBuddy -c 'Print CFBundleExecutable' "$plist")"
[[ "$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "$plist")" = "$version" ]]
[[ "$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$plist")" = 'com.querocura.xfactor' ]]
[[ "$(/usr/libexec/PlistBuddy -c 'Print LSMinimumSystemVersion' "$plist")" = '13.0' ]]
/usr/libexec/PlistBuddy -c 'Print NSCameraUsageDescription' "$plist"
/usr/libexec/PlistBuddy -c 'Print NSMicrophoneUsageDescription' "$plist"
lipo "$bin" -verify_arch "$machine"
if [[ "$mode" = signed ]]; then
  : "${APPLE_TEAM_ID:?missing expected Apple Team ID}"
  codesign --verify --deep --strict --verbose=2 "$app"
  codesign -dv --verbose=4 "$app" 2>&1 | grep -Fx "TeamIdentifier=$APPLE_TEAM_ID"
  codesign -dv --verbose=4 "$app" 2>&1 | grep '^Authority=Developer ID Application:'
  xcrun stapler validate "$app"
  xcrun stapler validate "$image"
  spctl --assess --type execute --verbose=2 "$app"
fi
python3 - "$bin" "$arch" "$version" <<'PY'
from subprocess import run
from sys import argv
result = run([argv[1], "--agram-package-smoke"], capture_output=True, text=True, timeout=50)
expected = f"AGRAM_MAC_SMOKE_OK {argv[2]} {argv[3]}"
print(result.stdout, end="")
if result.returncode or expected not in result.stdout.splitlines():
    print(result.stderr, end="")
    raise SystemExit("The packaged Mac app did not render its sign-in page")
PY
