#!/usr/bin/env bash
set -euo pipefail
smoke="$(dirname "${BASH_SOURCE[0]}")/smoke-native.sh"

# Exercise the entire launch check without requiring an emulator.
adb() {
  case "$*" in
    'shell dumpsys activity activities') printf '%s\n' "$FOREGROUND" ;;
    'install -r fake.apk'|'shell am force-stop '*|'shell am start -W -n '*) ;;
    *) return 96 ;;
  esac
}
sleep() { :; }
export -f adb sleep

verify() {
  local expected="$1" package="$2" record="$3" actual=0 output
  output=$(FOREGROUND="$record" bash "$smoke" fake.apk "$package" 2>&1) || actual=$?
  if [[ "$actual" != "$expected" ]]; then
    printf 'Expected %s, got %s for %s\n%s\n' "$expected" "$actual" "$record" "$output" >&2
    exit 1
  fi
}

base=com.querocura.agram
verify 0 "$base" "  topResumedActivity=ActivityRecord{123 u0 $base/.NativeActivity t8}"
verify 0 "$base" "  mResumedActivity: ActivityRecord{123 u0 $base/$base.NativeActivity t8}"
verify 0 "$base.preview" "  topResumedActivity=ActivityRecord{123 u0 $base.preview/$base.NativeActivity t8}"
verify 1 "$base" "  topResumedActivity=ActivityRecord{123 u0 $base/.NativeActivityDebug t8}"
verify 1 "$base" "  topResumedActivity=ActivityRecord{123 u0 $base.preview/$base.NativeActivity t8}"
verify 1 "$base.preview" "  topResumedActivity=ActivityRecord{123 u0 $base.preview/.NativeActivity t8}"
verify 1 "$base" "  mLastPausedActivity=ActivityRecord{123 u0 $base/.NativeActivity t8}"
echo "Native Android launch smoke regression checks passed."
