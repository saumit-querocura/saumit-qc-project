# Agram for Android

Agram for Android uses a [Trusted Web Activity](https://developer.chrome.com/docs/android/trusted-web-activity) to open the production app at `https://agram.querocura.com/app`. It uses the browser's web engine, existing Agram accounts and server, and the same permissions for web notifications and calls. There is no embedded WebView, Android-specific account, analytics SDK, or separate Android push backend. In a verified Trusted Web Activity, Android posts notifications as **Agram**, with Agram's status icon and notification permission. Chrome continues to provide Web Push transport in the background; no new service, Google Play listing, or Firebase setup is required. Use **Settings → Notifications** in Android for Agram's notification permission. A regular site tab still uses its own browser permissions; it is not the installed app. Test delivery after installing an updated signed APK, opening it once with its HTTPS association active, and tapping **Send test notification** in Agram. Test a message with the phone app backgrounded and the desktop app open; tapping the notification should open the relevant conversation. Reminders and incoming call notifications should also be checked. Force-stopping the app or restricting background activity may stop delivery. A notification can open a chat, not accept a typed reply directly.

## Try the preview

From a successful **Build Android app (Agram)** Actions run, download **Agram-Android-Preview**, extract it, and open `Agram-Android-Preview.apk` on a device with Android 8+ and an up-to-date browser (Chrome recommended). Install only the preview from the repository's own workflow. Android may require permission to install from the app opening this APK; turn that permission back off afterward. A locally built APK can also be installed via `adb install -r path/to/app-debug.apk`.

The preview is debug-signed with the separate ID `com.querocura.agram.preview`. Its browser bar is expected and does not indicate a bad installation. It should not be posted as a public release. Uninstall old preview builds if Android rejects a new build because its debug signing key differs; the public app will install separately.

Build locally with JDK 21, Gradle 8.13, and Android SDK platform 36 and build tools 36.0.0:

```sh
gradle -p android :app:assembleDebug :app:lintDebug
bash android/scripts/verify-preview.sh
```

## Publish a signed APK on Agram’s website

Direct distribution is independent of Google Play. The official APK uses package
`com.querocura.agram`. Keep the same permanent website signing certificate for future APKs;
Android will refuse to install a differently signed update over it. Keep an encrypted offline
backup of this signing key and its password with the repository owner. Never commit key material.

1. Configure GitHub Actions repository secrets `AGRAM_ANDROID_DIRECT_KEYSTORE_BASE64`
   (PKCS#12 with alias `agram-direct`) and `AGRAM_ANDROID_DIRECT_KEYSTORE_PASSWORD`, plus
   repository variable `AGRAM_ANDROID_DIRECT_CERT_SHA256` (64 lowercase hexadecimal characters).
2. From `main`, run **Publish signed Android APK (Agram)** with the exact app version.
   It verifies the package, target, fixed signer, and Android install/launch before publishing an APK
   and checksum. It does not modify the Windows latest release. An existing version is immutable;
   bump the app version before publishing changed binaries.
3. Set the server environment variable `AGRAM_ANDROID_APP_SIGNING_SHA256` to the same
   public certificate fingerprint in colon-delimited form, then restart. The trusted origin checks
   the app’s identity at `/.well-known/assetlinks.json`. The install page is `/android.html`.
4. Verify that the official installer opens with a fresh install, and that a later signed version
   installs over it without an uninstall. Verify full-screen launch on a normal Android phone.
   The app can still open in the browser if a browser or device cannot verify the association.

Do not create a differently signed Google Play build for this same app ID later. Set up
Play App Signing to preserve the direct app’s signing identity if cross-channel updates are desired.

## Google Play (optional; not required for direct downloads)

1. In QueroCura's Play Console, set up the app for package **com.querocura.agram** and [Play App Signing](https://developer.android.com/studio/publish/app-signing). Keep a secure backup of the upload key. Configure these GitHub Actions repository secrets (never paste their values in chat or commit them):
   - `AGRAM_ANDROID_UPLOAD_KEYSTORE_BASE64`: Base64 of the upload keystore
   - `AGRAM_ANDROID_STORE_PASSWORD`: keystore password
   - `AGRAM_ANDROID_KEY_ALIAS`: upload key alias
   - `AGRAM_ANDROID_KEY_PASSWORD`: key password
2. Run **Build Android app (Agram)** on `main` with **sign_bundle** enabled. The output is a verified upload-signed **Agram-Play-Upload.aab**, not an APK and not a published release. Its version matches `client/package.json`; bump Agram's stable version before uploading another release because Android requires an increasing version code.
3. In Play Console → **App integrity**, get the SHA-256 fingerprint of the **App signing key certificate**, not the upload key or a debug key. Deploy the updated Agram server and set its environment variable `AGRAM_ANDROID_APP_SIGNING_SHA256` to that colon-delimited value. During signing-key rotation, the server accepts a comma-separated list of legitimate production fingerprints. Restart Agram and check that [assetlinks.json](https://agram.querocura.com/.well-known/assetlinks.json) returns HTTP 200 JSON (no redirect), package `com.querocura.agram`, and exactly the intended fingerprint or fingerprints before testing fullscreen. Empty or malformed configuration grants no association. An internal app-sharing build may be signed with a different certificate, so use the Play **internal testing** track for the actual production signer check.
4. Complete the Play listing, Data safety, app access for review, content rating and applicable testing requirements before rollout. Use [Agram's privacy policy](https://agram.querocura.com/privacy.html); it describes how to request account deletion or do it in the web app. Confirm the current Play Console requirements for QueroCura's account rather than assuming a rollout date.
5. With a Play-installed build on a real Android phone, confirm the first launch is fullscreen (no browser URL bar when on Agram), and test an account with two workspaces: sign in, open a workspace, send and receive a message, create and edit a task and event, verify attachment upload/download, and test permissions and delivery for web notifications with the app in the background. Test calls and audio routing separately, including interruption from the OS. Check Back, offline/reconnect, and sign-out. Do not promote until these have been verified.

The emulator check exercises installation and handoff to Android's browser. It isn't a substitute for Play signing, verified production fullscreen, push delivery, or signed-in tests on a real phone.
