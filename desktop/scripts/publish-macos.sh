#!/usr/bin/env bash
# Called only after both disk images passed signing, notarization and Gatekeeper tests.
set -euo pipefail
version="$(node -p 'require("./desktop/package.json").version')"
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
tag=agram-macos
title="Agram for Mac v$version"
a="dmg/Agram-mac-$version-arm64.dmg"
b="dmg/Agram-mac-$version-x64.dmg"
[[ -s "$a" && -s "$b" ]]
notes="Native, Developer ID-signed and Apple-notarized installers for Apple silicon and Intel. Select the correct disk image, open it, then drag Agram into Applications. Quit Agram before replacing an existing copy. Source: https://github.com/$GITHUB_REPOSITORY/commit/$GITHUB_SHA"
# Keep serving the previous complete pair while the new names are uploaded. This stable Mac
# release is never marked latest; Windows keeps its existing NSIS update feed.
if metadata="$(gh release view "$tag" --json name,isDraft,assets)"; then
  old="$(jq -r '.name' <<<"$metadata")"
  if [[ "$old" == "$title" ]] && jq -e --arg a "${a##*/}" --arg b "${b##*/}" '.isDraft == false and any(.assets[]; .name == $a and .size > 0) and any(.assets[]; .name == $b and .size > 0)' <<<"$metadata" >/dev/null; then
    echo "Mac $version is already published."
    exit 0
  fi
  if [[ "$old" =~ ^Agram\ for\ Mac\ v([0-9]+\.[0-9]+\.[0-9]+)$ ]]; then
    oldver="${BASH_REMATCH[1]}"
    if [[ "$(printf '%s\n' "$oldver" "$version" | sort -V | tail -1)" != "$version" ]]; then
      echo 'Refusing to replace a newer Mac release.' >&2
      exit 1
    fi
  fi
  gh release upload "$tag" "$a" "$b" --clobber
else
  gh release create "$tag" "$a" "$b" --target "$GITHUB_SHA" --title "$title" --notes "$notes" --draft --latest=false
fi
gh release edit "$tag" --title "$title" --notes "$notes" --draft=false --latest=false
