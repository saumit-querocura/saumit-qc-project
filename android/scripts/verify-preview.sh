#!/usr/bin/env bash
set -euo pipefail
tools="${ANDROID_HOME:?Android SDK is required}/build-tools/36.0.0"
apk=android/app/build/outputs/apk/debug/app-debug.apk
manifest=$("$tools/aapt" dump badging "$apk")
grep -q "^package: name='com.querocura.agram.preview'" <<<"$manifest"
grep -q "^targetSdkVersion:'36'" <<<"$manifest"
grep -q "^sdkVersion:'26'" <<<"$manifest"
grep -q "^application-label:'Agram Preview'" <<<"$manifest"
# Agram has no ads or analytics, and its Play listing says it doesn't use the advertising ID
if grep -q "com.google.android.gms.permission.AD_ID" <<<"$manifest"; then echo "The app must not declare the advertising ID permission" >&2; exit 1; fi
"$tools/apksigner" verify "$apk"
cp "$apk" android/app/build/Agram-Android-Preview.apk
