# Agram for macOS

Agram ships two native disk images: Apple silicon (arm64) and Intel (x64). Both require macOS 13 Ventura or later on a compatible Mac. The app connects to the same hosted Agram service as Windows. First release uses manual updates; it does not use the Windows updater, change the Windows download URL, or require importing the Windows certificate.

## Build and test

The **Build macOS app (Agram)** GitHub Actions workflow builds on an Apple silicon runner and an Intel runner. Both mount the actual disk image, check the architecture and bundle metadata, and launch the packaged app to verify that the sign-in form loads. These short-lived QA artifacts are not customer downloads and do not carry an approved Developer ID.

Optional local package build on a Mac with Node 22:

```sh
npm ci --prefix client
npm ci --prefix desktop
npm run dist:mac --prefix desktop -- --arm64 -c.mac.identity=- -c.mac.hardenedRuntime=false -c.mac.notarize=false -c.dmg.sign=false
bash desktop/scripts/verify-macos.sh arm64
```

Use `--x64` and `x64` on an Intel Mac. For an end-user smoke test on each supported architecture, install in Applications, sign in to a test workspace, check the Dock menu, notifications, a call and screen sharing. CI's startup check does not exercise those interactive flows.

## Enable the official download

A maintainer with access to the QueroCura Apple Developer account and repository should configure these **GitHub Actions repository secrets**:

| Secret | What to store |
| --- | --- |
| `MAC_CSC_LINK` | Base64-encoded Developer ID Application certificate export (.p12) **with** its private key |
| `MAC_CSC_KEY_PASSWORD` | Password for that export |
| `MAC_NOTARY_KEY_BASE64` | Base64-encoded App Store Connect team API key (.p8) authorized for notarization |
| `MAC_NOTARY_KEY_ID` | App Store Connect API key ID |
| `MAC_NOTARY_ISSUER_ID` | App Store Connect issuer ID |
| `MAC_APPLE_TEAM_ID` | Apple Developer Team ID that owns the certificate |

Never paste a private key into a chat or commit it. See Apple's [Developer ID guidance](https://developer.apple.com/developer-id/) and [notarization documentation](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution/).

From Actions, run **Build macOS app (Agram)** on **main** with **publish** checked and the exact main version entered. Preflight rejects the wrong branch, version, or missing secret names before signing. It signs both apps, notarizes and staples the apps and disk images, and verifies the Developer ID team, Gatekeeper and startup on both architectures. No unsigned artifact is promoted. The stable Mac release is intentionally never marked GitHub's latest release; Windows keeps using `releases/latest` and its existing update feed.

The website's `/mac.html` page only exposes links once the approved release advertises a full matching pair. Keep the Mac release title in the form `Agram for Mac vX.Y.Z`. If the signing secrets are missing or any check fails, use the web app while the public installer remains unavailable.

On macOS 14 Sonoma or newer, open Agram in Safari and choose **File → Add to Dock** to install the web app without a native installer. [Apple’s setup instructions](https://support.apple.com/en-in/104996) cover this option.
