# Google sign-up and sign-in

Create a Google Cloud OAuth client with application type **Web application**. Configure the OAuth consent screen for external users and add this authorized redirect URI:

`https://agram.work/api/auth/google/callback`

On the AWS deployment, create both values as **SecureString** parameters in Systems Manager Parameter Store, then run `/usr/local/bin/agram-run` through Run Command or run the deploy workflow again:

- `/agram/secrets/QC_GOOGLE_CLIENT_ID`: the OAuth web client ID.
- `/agram/secrets/QC_GOOGLE_CLIENT_SECRET`: the OAuth web client secret. Keep this out of the repository and client build.

`QC_PUBLIC_URL=https://agram.work` is already supplied by the AWS deployment.

The Google option appears on the web sign-up and sign-in forms only when all three settings are present. Publish the OAuth consent screen for external users before rolling out publicly. New Google users get a verified Agram account, whether they started from the sign-up or the sign-in form; a team invite in the link is kept either way. An existing password account with the same email must continue using its password; accounts are never linked automatically. The Windows desktop and native Android apps keep their current sign-in flow until they have a secure external-browser handoff.
