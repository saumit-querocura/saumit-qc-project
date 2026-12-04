#!/usr/bin/env bash
set -euo pipefail
app="${2:-com.querocura.agram.preview}"
apk="${1:-Agram-Android-Preview.apk}"
url=https://agram.querocura.com/app
# Detect the browser before starting the app. A browser is essential to running the preview.
browser=$(adb shell cmd package resolve-activity --brief --user 0 -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d "$url" | tr -d '\r' | tail -1 | cut -d/ -f1)
[[ "$browser" == com.android.chrome || "$browser" == com.android.browser ]]
adb install -r "$apk"
package_info=$(adb shell dumpsys package "$app")
grep -Fq 'android.permission.POST_NOTIFICATIONS' <<<"$package_info"
grep -Fq 'AgramNotificationService' <<<"$package_info"
adb logcat -c
adb shell am start -W -n "$app/com.querocura.agram.LaunchActivity"
for i in {1..35}; do
  foreground=$(adb shell dumpsys activity activities | grep -E 'mResumedActivity|topResumedActivity' || true)
  launch=$(adb logcat -d -s ActivityTaskManager:I AndroidRuntime:E)
  if grep -Fq "$browser/" <<<"$foreground" && grep -Fq 'https://agram.querocura.com' <<<"$launch"; then
    # The activity log redacts URL paths, so assert the exact path separately at the entry point.
    grep -Fq "\"$url\"" android/app/src/main/java/com/querocura/agram/LaunchActivity.java
    echo "Android installed $app and handed off to $browser."
    exit 0
  fi
  sleep 1
done
printf '%s\n%s\n' "$foreground" "$launch"
exit 1
