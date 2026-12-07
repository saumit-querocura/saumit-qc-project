# Production checklist

What Agram needs before many teams rely on it. **Done** items are built into the app; **You** items need someone at QueroCura (an account, a decision, or a secret only you should hold).

## 1. Hosting

| | Item | Status |
|---|---|---|
| Done | **AWS, Mumbai** (`ap-south-1`): the whole setup is in `deploy/aws/agram.yaml`, with daily disk snapshots, encrypted off-site copies to S3, alarms by email, automatic recovery, logs and deploys from GitHub. Indian teams' data stays in India. | ✅ new |
| You | **Where the server runs.** Agram runs on AWS at `agram.querocura.com` (one machine for every team). Follow `deploy/aws/README.md`: create the AWS account, build the stack, connect GitHub, then move the data. | In progress |
| You | **The domain**: point the `agram.querocura.com` A record at the AWS Elastic IP (`deploy/aws/README.md` §6). HTTPS is then automatic. | Waiting |
| Done | Health check (`/api/health`), automatic restart, safe shutdown, gzip, caching, HTTPS-only cookies and headers. | ✅ |
| Done | Security headers: Content Security Policy (only Agram's own scripts can run), no framing, HSTS, nosniff. | ✅ |
| Done | Rate limits on sign-in, sign-up, password reset and invites; fair-use limit on the API; file-storage quota per team. | ✅ |

## 2. Settings to fill in (secrets: set them on the server, never in chat or in the code)

The server lists anything missing in its log at start-up (`[setup] … not ready`) and on the status page.

| Setting | What for | Guide |
|---|---|---|
| `QC_PUBLIC_URL` | Password-reset links | `store/SETUP.md` |
| `QC_SMTP_HOST`, `QC_SMTP_PORT`, `QC_SMTP_USER`, `QC_SMTP_PASS`, `QC_MAIL_FROM` | Password-reset email (Brevo, free) | `store/SETUP.md` §1 |
| `QC_CF_TURN_KEY_ID`, `QC_CF_TURN_TOKEN` (Cloudflare), and/or `QC_TURN_URL` + `QC_TURN_SECRET` (coturn), `QC_METERED_DOMAIN` + `QC_METERED_KEY` | Calls on strict networks; several relays can run together | `store/SETUP.md` §2 |
| `QC_S3_ENDPOINT`, `QC_S3_BUCKET`, `QC_S3_REGION`, `QC_S3_KEY_ID`, `QC_S3_SECRET`, `QC_BACKUP_KEY` | Encrypted off-site backups | §3 below |
| `QC_OPS_TOKEN` | Your private status page | §4 below |
| `QC_DATA_KEY` | The key that encrypts uploaded files and two-step secrets. **Set it as a secret and keep a copy in your password manager**: without it, uploaded files can't be opened. If it isn't set, the server makes one in `<data>/.data-key`. | §5 below |
| `ANTHROPIC_API_KEY` | Optional. Smarter understanding for the Agram assistant: when it isn't sure what someone meant, the words (never audio) go to Claude, which rewrites them as commands the app carries out. Paid per use (Claude API). Set `QC_ASSISTANT_AI=off` to turn it off again. | `store/SETUP.md` §3 |
| `QC_TRUST_PROXY=1` | Already set on the AWS server | – |
| `QC_LANDING=off` | Optional. The website (`client/public/home.html`) shows at the front page of any public address (a domain name such as `agram.querocura.com`); the app is at `/app`. On the office network (IP addresses, computer names, `.local`) `/` stays the app. Set this to show the app at `/` everywhere. | – |

## 3. Backups

| | Item | Status |
|---|---|---|
| Done | Every team backed up daily, last 14 kept (consistent SQLite snapshots). | ✅ |
| Done | **The accounts database** (logins, teams, who is in which team) is now backed up daily too. Before this, only the teams were. | ✅ new |
| Done | **Encrypted off-site copies** to any S3-compatible storage. Encrypted on the server (AES-256-GCM), so the storage company can't read them. | ✅ new |
| You | Create the storage bucket and set the settings below. | Waiting |
| You | Once a month, practise a restore (below). A backup you have never restored is only a hope. | – |

**Set up off-site backups (Backblaze B2 example; Cloudflare R2, Wasabi or AWS S3 work the same):**
1. Create an account at backblaze.com and choose B2 Cloud Storage. It has a free allowance (check the current amount at sign-up). Create a **private** bucket, e.g. `xfactor-backups`.
2. Under **Application Keys**, add a key limited to that bucket with read and write access. Note the *keyID*, *applicationKey* and the bucket's *Endpoint* (like `s3.us-west-004.backblazeb2.com`).
3. Make a long passphrase (6+ random words) and **save it in a password manager**. Without it, nobody (including us) can open the copies.
4. Set the settings (AWS: Parameter Store, `/agram/secrets/NAME`, see `deploy/aws/README.md` §4; an office host computer: `setx …`, then fully quit and reopen Agram):
   ```
   QC_S3_ENDPOINT=https://s3.us-west-004.backblazeb2.com
   QC_S3_REGION=us-west-004
   QC_S3_BUCKET=xfactor-backups
   QC_S3_KEY_ID=<keyID>
   QC_S3_SECRET=<applicationKey>
   QC_BACKUP_KEY=<your passphrase>
   ```
5. The next daily backup uploads `accounts/day-NN.db.xfb` and `teams/team-<id>/day-NN.db.xfb`. The status page shows `uploads` and any `last_error`.

**Restore (practise this):**
1. Download a `.db.xfb` file from the bucket.
2. `QC_BACKUP_KEY="<passphrase>" node scripts/decrypt-backup.mjs day-03.db.xfb restored.db` (run from the `server` folder).
3. `node scripts/decrypt-backup.mjs --check restored.db` should say `integrity: ok`.
4. To really restore: stop the server, put `accounts.db` in the data folder and each team's file in `teams/<id>.db`, then start it again.

## 4. Watching the server

| | Item | Status |
|---|---|---|
| Done | `GET /api/ops/status` with `Authorization: Bearer <QC_OPS_TOKEN>`: version, uptime, memory, free disk, counts (no names or content), backup health, email, call relay, setup checks and the last server errors. It stays hidden (404) unless the token is set and correct. | ✅ new |
| You | Set `QC_OPS_TOKEN` to 24+ random characters, e.g. from `node -e "console.log(crypto.randomBytes(24).toString('base64url'))"`. | Waiting |
| You | A free uptime monitor (e.g. UptimeRobot) on `https://<your address>/api/health`, emailing you if it stops answering. | Waiting |

## 5. Security and encryption

| | Item | Status |
|---|---|---|
| Done | Two-step sign-in with a **6-digit code by email** (no app needed; needs email set up, see SETUP.md §1). An authenticator app is optional, with recovery codes. Signed-in devices you can sign out; an email on sign-in from a new device. | ✅ new |
| Done | Team admins can require two-step sign-in; an audit log records roles, removals, invites, branding, calendar and backup actions. | ✅ new |
| Done | New accounts confirm their email address with a 6-digit code (when email is set up). Accounts from before count as confirmed. | ✅ new |
| Done | Common and guessable passwords are refused (including common Indian ones, like `india@123`). | ✅ new |
| Done | Uploaded files are encrypted on disk (AES-256-GCM); two-step secrets are encrypted in the database. | ✅ new |
| Done | Locked notebook pages: end-to-end encrypted in the browser (PBKDF2 + AES-256-GCM); the server never sees the text. | ✅ new |
| You | Set `QC_DATA_KEY` (e.g. `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`) and keep a copy safe. Set it **before** the first upload: files from before it was set stay encrypted with the old key in `.data-key`. | Waiting |

## 6. Privacy and legal (LGPD / GDPR / India's DPDP Act)

| | Item | Status |
|---|---|---|
| Done | Privacy policy and terms pages; sign-up says people agree to them. | ✅ |
| Done | Delete my account (Settings), permanent delete of anything, backups replaced within 14 days. | ✅ |
| Done | **Download my data** (Settings → Your data): everything about the person in every team, as one file. | ✅ new |
| Done | Privacy policy has a section for India's DPDP Act 2023: rights, Grievance Officer, Data Protection Board. | ✅ new |
| Done | Grievance Officer named on the privacy page (Udantika Dhar, CEO): `grievance@querocura.com`, plus `privacy@querocura.com` for questions. Both are ImprovMX aliases; test them now and then. | ✅ new |
| You | Have someone at QueroCura read the privacy policy and terms (they are a good start, not legal advice). | Waiting |

## 7. Code health

| | Item | Status |
|---|---|---|
| Done | 67 automated tests run on every push. | ✅ |
| Done | Every push checks dependencies for known security problems (`npm audit`). | ✅ new |
| Done | Dependabot opens weekly pull requests for updates. | ✅ new |
| Done | Signed desktop updates (signature checked before installing). | ✅ |

## 8. Microsoft Store

See `store/listing.md`. Still to do by you: reserve the name (the "Agram" name may clash with the TV show's trademark), keep the signing certificate (`.pfx`) somewhere private and out of shared folders, and add the `STORE_*` repository variables so the Store package builds.

## Later (worth doing as Agram grows)

- Two-step sign-in for admins.
- A second server region, or a managed database, once one server is no longer enough. The load test handled 3,000 teams on one small machine.


## Private product statistics (optional)

The hosted app's top-right **Analytics** shortcut (also **Settings → Product stats**) is not a workspace-admin permission. It is off unless the operator sets all of:

- `QC_STATS_OWNER_ACCOUNT_ID`: the immutable numeric ID of the intended existing account in the production `accounts.db` `users` table (not the email or a team ID).
- `QC_STATS_OWNER_EMAIL`: the same account's verified login email. Look up only that existing account by email on the host; do not grant a role based on email alone.
- `QC_STATS_KEY`: a separate stable secret of at least 32 characters, preferably 32 random bytes encoded as hex. Don't check it in or rotate it routinely; rotation breaks Windows install deduplication.
- `QC_STATS_ORIGIN`: the public site origin (for Agram, `https://agram.querocura.com`); falls back to `QC_PUBLIC_URL`.

The owner uses their normal signed-in account. The server independently checks the account ID, verified email, and a current session on every stats request. Restart with the configuration only when ready to begin measuring, including the public privacy notice. The desktop setting allows an app copy to opt in explicitly; test/unpackaged builds and alternate team hosts do not report.

Account history is derived from currently retained account creation dates, not accounts that were deleted. Website stats count successful public-page requests; estimated daily visitors deduplicate by a short-lived per-day key and are not unique people over the selected range. The keys are kept for the current and previous UTC day, with aggregate history retained. Windows first-seen counts reflect opted-in app copies reaching the service; updates keep the same ID. Both start on rollout, not at each visitor's original visit or installation. Existing GitHub installer-asset downloads come from the public release API, can include updates/repeats, and are neither installs nor Microsoft Store figures. Older visitor or install figures would need an existing analytics/log or store export. Nothing is backfilled with zeroes.

The main numbers include the current UTC day. Period comparisons use equal-length complete UTC windows ending yesterday and leave comparisons unavailable if either window predates full tracking. The signup-to-workspace indicator counts retained membership records for accounts that have had a full seven days to join; it is not a website conversion rate.

### Host rollout and smoke test

1. Identify the process actually serving the public `/api/health`. Record its current revision, launch settings and persistent data path. Back up the existing database and team data with the host's normal backup procedure; verify it before restarting. Do not point the new build at a fresh data directory. For a desktop-hosted server, the live database sits in the host's Electron user data under `team-server/accounts.db`. Updating GitHub alone does not update that embedded server.
2. Build the server and web assets from the same reviewed revision, and first start it on the host with collection unset. For a Node checkout use `npm ci --prefix server`, `npm ci --prefix client`, and `npm run build:web`; restart through the existing process manager. For an embedded desktop host, build the installer from that revision and update the host through its approved installer channel. Confirm `https://agram.querocura.com/api/health`, public landing, privacy notice and app login still work. The dashboard must not appear before configuration is set.
3. On the host, look up exactly one verified existing owner account. For Node 22+ this read-only check accepts the absolute database path and the requested account email as arguments, prints only the ID, and fails closed on an absent or unverified account:

   ```sh
   node -e "const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync(process.argv[1],{readOnly:true});const rows=db.prepare('SELECT id FROM users WHERE email = ? COLLATE NOCASE AND email_verified = 1').all(process.argv[2]);if(rows.length!==1){console.error('Expected exactly one verified owner');process.exitCode=1}else{console.log(rows[0].id)};db.close()" "/absolute/path/to/accounts.db" "owner@example.com"
   ```

4. Set the four settings for the **existing** host process using its private environment or secret store. Generate the key locally with `node -p "require('node:crypto').randomBytes(32).toString('hex')"`; do not paste the key or database into a support conversation. Keep the key stable across restarts. If Agram itself hosts on Windows, launch it via the hosting user's existing service or task with those variables in the Agram process environment. A tray process that's already running won't pick up the changed environment; fully quit it before relaunching. Do not configure the secret on regular clients. For Compose, pass the private settings to the service with an operator-only override; do not commit them to `docker-compose.yml`. Keep the existing mount, proxy and port settings.
5. Restart in a maintenance window. From the official public address, check: signed out cannot read stats; the verified owner sees **Analytics** in the top-right and can open the drawer and export CSV; a different signed-in workspace admin does not see the shortcut or receive any stats. Visit the public landing page in a normal browser with both privacy signals off and confirm the pageview count increases. Verify an opted-in packaged Windows copy against the official HTTPS origin separately, after its updated app has been installed. Check the known historical data sources; no pre-rollout pageviews or installs can be inferred.
6. To stop collection and hide the dashboard, remove the owner settings from the host process and restart. Keep the database and the private stats key for recovery; do not replace live data with a blank database or casually restore over newer writes. If the build itself needs rollback, restart the prior tested revision with the same data mounts and service configuration, then recheck the public health, login and workspace access.
