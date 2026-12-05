# Agram-owned Android push (release qualification)

The website APK remains the distribution method. The older APK launches a Trusted
Web Activity and Chrome can post its Web Push alerts itself. The new, configured
APK uses an Agram Android activity and receives **data-only** Firebase Cloud Messaging
(FCM) pushes. Only Agram's process posts a notification. This does not require an
Agram Play Store listing, Google Play Console, or Firebase Analytics. FCM does require
supported Google Play services on the phone. The app inbox is still available without it.

FCM receives an installation token, an opaque binding, an alert category, and the
IDs needed to open the relevant Agram screen. It does not receive message previews,
user names, account IDs, or team names. Android displays generic text. Sign-out clears
the local binding and the session's server registration. Logged out or expired
sessions cannot receive new pushes. Browser and desktop delivery are unchanged.

## Configuration

1. Use an organization-owned Firebase project. Register Android package
   `com.querocura.agram` and enable the FCM API. Do not add Analytics. For a configured
   QA build in another package, register `com.querocura.agram.preview` separately.
2. From that app's Firebase settings, set the GitHub repository variables
   `AGRAM_FCM_PROJECT_ID` (project ID), `AGRAM_FCM_APP_ID` (Android app ID), and
   `AGRAM_FCM_SENDER_ID` (project number); set the client SDK key as GitHub secret
   `AGRAM_FCM_API_KEY`. Restrict usage to the Android APIs this SDK needs;
   this client key is embedded in the APK and is not the server credential.
3. Give a dedicated server service account the minimum permission to send FCM
   messages for that project (`cloudmessaging.messages.create`). Store its credential
   JSON in a private file readable only by the service user. Set
   `QC_ANDROID_FCM_CREDENTIALS` to that file's path on the server. Never commit
   the file or include it in an APK, workflow artifact, or chat. Credentials
   alone leave native delivery off. Set `QC_ANDROID_FCM_ACCOUNTS` to a comma-separated
   list of positive account IDs for a limited pilot, or leave it unset to keep
   native registration and all sends off. Set to `all` only after device qualification.
   Apply with a controlled server restart. This gate does not change web push.
4. Without all four Android config values, the build does not switch to the new
   shell. The existing public release remains unchanged. Do not bump the public
   APK until the tests below pass on a configured candidate. Do not overwrite an
   existing version. Use the same application ID and permanent website signer.

## Required checks before publication

- Run the GitHub Android smoke. It verifies the package owning the posted alert,
  the stale-binding rejection, and the Open chat action's creator. That isolated
  test does **not** verify server → FCM → phone delivery.
- Test through in-app Settings → Notifications → Send test notification on a
  physical Android with Play services. Long-press the result: OS details must
  show **Agram**, not Chrome. Then background or swipe away Agram (not Android
  Force stop), lock the phone, and send a message from a separate test account.
  Confirm one Agram alert and that tapping it opens the right conversation and
  team. From the separate test account, assign a task in the test workspace.
  Confirm one Agram task alert and that tapping it opens the correct task/team.
  Repeat for reminders, calls and permission denial/re-enable.
- Test sign-out, revoked session, account switch, restart, and notification
  permission off. A queued push for a previous account must not display.
- Install over the last official APK. Login may be needed once because the new
  app keeps its own session separate from Chrome. Old separately enabled Chrome
  website notifications are controlled by Chrome and may still appear until
  disabled in the site's Chrome permissions. Do not disable Chrome's alerts for
  other users or clear their Chrome browsing data. Verify no duplicate on the
  migration device.
- Verify navigation, login, uploads and downloads, audio and calls, deep links,
  narrow layout and keyboard in the Android shell. Windows and web should still
  receive notifications on their existing delivery paths.
