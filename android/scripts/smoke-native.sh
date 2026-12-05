#!/usr/bin/env bash
set -euo pipefail
app="${2:-com.querocura.agram.preview}"
apk="${1:-android/app/build/outputs/apk/debug/app-debug.apk}"
test_apk="${3:-}"
adb install -r "$apk"
adb shell am force-stop "$app"
adb shell am start -W -n "$app/com.querocura.agram.LaunchActivity"
# Android can abbreviate the class only when it is inside the application package.
full="$app/com.querocura.agram.NativeActivity"
short=""
if [[ "$app" == com.querocura.agram ]]; then short="$app/.NativeActivity"; fi
ready=false
for _ in {1..30}; do
  foreground=$(adb shell dumpsys activity activities | grep -E 'mResumedActivity|topResumedActivity' || true)
  if awk -F '[[:space:]{}]+' -v full="$full" -v short="$short" '
    { for (i = 1; i <= NF; i++)
        if ($i == full || (short != "" && $i == short)) found = 1 }
    END { exit !found }
  ' <<< "$foreground"; then ready=true; break; fi
  sleep 1
done
[[ "$ready" == true ]] || { printf '%s\n' "$foreground"; exit 1; }
if [[ -n "$test_apk" ]]; then
  adb install -r "$test_apk"
  adb shell pm grant "$app" android.permission.POST_NOTIFICATIONS
  output=$(adb shell am instrument -w "$app.test/com.querocura.agram.NativeNotificationSmoke")
  printf '%s\n' "$output"
  grep -Fq "AGRAM_NATIVE_NOTIFICATION_OWNER=$app" <<< "$output"
  grep -Fq "AGRAM_NATIVE_ASSIGNMENT_OWNER=$app" <<< "$output"
fi
