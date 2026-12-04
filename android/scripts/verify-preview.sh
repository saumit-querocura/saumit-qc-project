#!/usr/bin/env bash
set -euo pipefail
tools="${ANDROID_HOME:?Android SDK is required}/build-tools/36.0.0"
apk=android/app/build/outputs/apk/debug/app-debug.apk
manifest=$("$tools/aapt" dump badging "$apk")
grep -q "^package: name='com.querocura.agram.preview'" <<<"$manifest"
grep -q "^targetSdkVersion:'36'" <<<"$manifest"
grep -q "^sdkVersion:'26'" <<<"$manifest"
grep -q "^application-label:'Agram Preview'" <<<"$manifest"
"$tools/apksigner" verify "$apk"
cp "$apk" android/app/build/Agram-Android-Preview.apk
