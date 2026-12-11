# Google sign-up and sign-in

Create a Google Cloud OAuth client with application type **Web application**. Configure the OAuth consent screen for external users and add this authorized redirect URI:

`https://agram.work/api/auth/google/callback`

Set these private environment variables on the Agram server, then restart it:

- `QC_GOOGLE_CLIENT_ID`: the OAuth web client ID.
- `QC_GOOGLE_CLIENT_SECRET`: the OAuth web client secret. Keep this out of the repository and client build.
- `QC_PUBLIC_URL=https://agram.work`: the public address already used for email links.

The Google option appears on the web sign-up and sign-in forms only when all three settings are present. Publish the OAuth consent screen for external users before rolling out publicly. New Google users get a verified Agram account. An existing password account with the same email must continue using its password; accounts are never linked automatically. The Windows desktop and native Android apps keep their current sign-in flow until they have a secure external-browser handoff.
