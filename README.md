# Agram

Agram is a task-management and organising app for **any company, department, club or group**. Anyone can sign up, create a team and invite people with a link. One account can be in **any number of teams**, with a switcher at the top of the sidebar. Each team's admins can **brand it as their own**: logo, colours, app name, font and corner style. The whole app, light and dark, then takes on that look for the team's members.

It runs as a **Windows app** (Microsoft Store or direct download) and in **any browser**, including on phones.

```
┌──────────────────────┐        ┌────────────────────────────────────────┐
│ Windows app          │──┐     │  Agram server (server/)             │
│ Electron + React UI  │  ├────▶│  REST API · WebSocket live sync        │
└──────────────────────┘  │     │  accounts.db      people & teams       │
┌──────────────────────┐  │     │  teams/<id>.db    one file per team    │
│ Browser / phone      │──┘     │  also serves the web UI                │
└──────────────────────┘        └────────────────────────────────────────┘
```

**Teams are isolated by design.** Every team's data is in its own SQLite file. Each request runs inside exactly one team, chosen by the `X-Team` header and checked against the person's memberships. One team's tasks can never appear in another team's queries.

## Agram cloud (worldwide)

One server hosts every team. **The cost does not depend on the number of companies.** You pay for the server only, and one small machine handles hundreds of teams.

**Fly.io** (recommended, about $2–5/month; it needs a payment card):

1. Install the Fly command line tool and sign in: `fly auth login`.
2. In this folder, run `fly launch --no-deploy --copy-config`, then choose an app name and update `app =` in `fly.toml`.
3. Create the data disk: `fly volumes create xfactor_data --size 1 --region bom` (use the region from `fly.toml`).
4. Deploy: `fly deploy`. Your address will be `https://<app-name>.fly.dev`. You can add your own domain later with `fly certs add app.yourdomain.com`.
5. In GitHub, go to **Settings → Secrets and variables → Actions → Variables** and add `XFACTOR_CLOUD_URL` with that address. The Store app connects to it.

Any host that runs a Dockerfile with a persistent disk also works: Railway, Render, or a €4/month VPS with `docker compose up -d`. Set these environment variables:

| Variable | Cloud value | Why |
|---|---|---|
| `QC_CLOUD` | `1` | Team admins can't pick folders on the server's disk. Backups are automatic. |
| `QC_TRUST_PROXY` | `1` | One proxy hop, so sign-in limits apply per visitor. |
| `QC_DATA_DIR` | `/data` | Must be on the persistent disk. |
| `QC_MAX_TEAMS` | `25` (default) | Teams per person. |
| `QC_SIGNUPS_PER_HOUR` | `30` (default) | New accounts per visitor address per hour. |
| `QC_OPEN_TEAMS` | `500` (default) | Team databases kept open at once; others reopen on demand. |
| `QC_API_PER_MINUTE` | `600` (default) | Fair-use requests per person per minute. |

**Built for thousands of teams:** team databases are opened on demand and the least recently used are closed (500 open by default, 512 KB cache each). Each team's next reminder and morning-brief time is stored in `accounts.db`, so a restart opens no team. Compiled queries are reused. Password checks run on worker threads, so a burst of sign-ins never stalls the server. In a test with 3,000 teams on one server: restart in 0.26 s, 6,000 requests spread randomly across all teams at about 600 per second with 0 wrong answers, other requests answering in 1 ms during 300 simultaneous sign-ins, and 440 MB of memory. Reminders and morning briefs only open a team when something is due. Daily backups skip teams that haven't changed. Responses are compressed and app files are cached for a year. In a test, 300 teams on one server answered random requests in about 4 ms each, with no data crossing between teams.

**Moving the existing QueroCura team to the cloud:** stop Agram on the host laptop, copy `%APPDATA%\Agram\team-server` (`accounts.db` and the `teams` folder) to the cloud disk's `/data`, then start the cloud server. Everyone's accounts, passwords, tasks and the invite code carry over.

**Upgrading from 1.x** happens automatically. The first start of 2.0 turns the single-team database into `accounts.db` plus `teams/1.db`, keeping everyone's sign-in, roles, tasks and invite code. Apps from before 2.0 keep working against a 2.0 server while they update, because a person in exactly one team gets that team automatically.

## Messages, calls and documents

- **Messages:** every team has an *Everyone* chat, plus direct and group chats (up to 50 people). Messages arrive live, unread counts show in the sidebar, and you get desktop notifications. Sending is retried safely (no duplicates), and you can edit or delete your own messages; admins can delete any.
- **Calls:** voice and video calls with screen sharing, for up to 8 people. Calls use WebRTC: sound and video go directly between the people in the call, and the server only rings and connects them. Calls are noted in the chat, including missed calls.
  - Most calls connect directly. About 1 in 10, between strict office or mobile networks, needs a **TURN relay**. Add one with `QC_TURN_URL` (e.g. `turn:turn.example.com:3478`), `QC_TURN_USER` and `QC_TURN_PASS`. Metered.ca, Cloudflare Calls or your own `coturn` all work.
- **Documents:** attach files to tasks, or send them in chats (25 MB each by default). Images preview; other files download. Files are stored in `data/files/team-<id>/` and are deleted from disk when their task, message or team is deleted. `QC_MAX_FILE_MB` (default 25) and `QC_TEAM_STORAGE_MB` (default 2048) set the limits. The daily database backups don't include files, so back up `data/files` with your hosting provider's disk snapshots.

## Password reset by email (optional)

Set `QC_SMTP_HOST`, `QC_SMTP_PORT`, `QC_SMTP_USER` and `QC_SMTP_PASS` (or a single `QC_SMTP_URL`; any SMTP provider, e.g. `smtps://user:password@smtp-relay.brevo.com:465`; Brevo, Mailgun, Amazon SES or Gmail with an app password all work) and `QC_PUBLIC_URL` (the address people open Agram at, e.g. `https://app.example.com`). Optionally set `QC_MAIL_FROM`. Admins can check it in **Settings → Email → Send me a test email**. Step-by-step Brevo setup, for the host laptop and for the cloud, is in `store/SETUP.md`. "Forgot password?" then emails a one-hour, single-use link. Using it signs the account out everywhere. Reset links are built only from `QC_PUBLIC_URL`, never from request headers. Without email, team admins can still set a temporary password for people who are only in their team. Anyone can use **Settings → Sign out of all other devices**.

## Notifications when Agram is closed

- **Windows app:** closing the window keeps Agram running in the tray, without background slowdown, so calls ring and messages pop up instantly. It starts with Windows by default. **Quit** in the tray menu warns that calls won't ring while it's closed.
- **Browser and phones (installed web app):** standard web push. After someone allows notifications, messages, assignments, mentions, reminders and incoming calls show as system notifications even when no Agram tab is open. On Windows, Edge or Chrome needs "continue running in the background" (on by default); on iPhone, add Agram to the Home Screen first. Call notifications stay on screen until you answer. Clicking one opens the right team and chat or task, and an incoming call rings as soon as Agram opens. VAPID keys are generated automatically. Set `QC_VAPID_SUBJECT` to `mailto:you@yourcompany.com` in the cloud.

## Languages

The interface is available in **English** and **Português (Brasil)**. People choose a language in Settings → Appearance or on the sign-in screen; the default follows the device's language. Starter projects are created in the chosen language. Translations live in `client/src/i18n.js`: an exact-text dictionary plus a few patterns for sentences with numbers. Text people write (tasks, messages, names) is never translated. Notifications and digests written by the server are still in English.

## Publishing on the Microsoft Store

The Store signs the app itself, so Store users never see certificate or SmartScreen warnings, and updates come from the Store.

1. Create a developer account at **partner.microsoft.com** (free for individuals; companies pay a one-time fee).
2. **Apps and games → New product → MSIX or PWA app**, then reserve the name (for example *Agram*).
3. Open **Product management → Product identity** and copy three values into GitHub variables (**Settings → Secrets and variables → Actions → Variables**):
   - `STORE_IDENTITY_NAME` = *Package/Identity/Name*
   - `STORE_PUBLISHER` = *Package/Identity/Publisher* (starts with `CN=`)
   - `STORE_PUBLISHER_NAME` = *Package/Properties/PublisherDisplayName*
4. Make sure `XFACTOR_CLOUD_URL` is set (see above). After the Store listing is live you can also add `XFACTOR_STORE_URL`, which invite messages will link to.
5. Run the **Build Windows app** workflow. The **Agram-Microsoft-Store** artifact contains `Agram-Store-<version>.appx`.
6. Everything for the listing (description in English and Portuguese, features, keywords, age-rating answers, the `runFullTrust` explanation and 1920×1080 screenshots) is in `store/listing.md` and `store/screenshots/`. Email and call-relay setup are in `store/SETUP.md`.
7. In Partner Center, start a submission: upload the `.appx` under **Packages**, fill in the listing and age rating, and set the privacy policy URL to `https://<your cloud address>/privacy.html`. Review `client/public/privacy.html` first, including the contact address.
7. Electron apps declare the `runFullTrust` capability. Partner Center asks why; answer: *"Desktop app built with Electron; needs full trust to show notifications, a tray icon and start with Windows."*

In the Store version, "Host the team on this computer" is turned off, and update prompts are replaced by Store updates. The direct-download `.exe` keeps self-hosting for teams that want their data on their own computer.

## Rolling Agram out to the team

1. **Signing certificate (one time, about 5 minutes).** Follow *Updates → One-time setup: the permanent signing certificate* below and add the two GitHub secrets. Until they exist, no release is published.
2. **Publish the release.** Re-run the latest **Build Windows app** run on `main` (Actions tab → the run → *Re-run jobs*), or push any change to `main`. That publishes `Agram-Setup.exe` at <https://github.com/saumit-querocura/saumit-qc-project/releases/latest>.
3. **The host computer** (your laptop for now):
   - Install Agram and choose **Host the team on this computer**.
   - Allow it through Windows Firewall on **Private networks**.
   - Create the admin account.
4. **Work through *Get your team set up* on Home:**
   - name the team
   - create a project or two
   - save a template for repeat work
   - set a second backup folder (OneDrive or a USB drive)
   - optionally import your existing tasks from a spreadsheet (Settings → Import tasks)
5. **Invite people.** Go to People → **Invite people** → *Copy invite message* and send it by email, WhatsApp or Teams. It has the download link, install tips and the invite code.
6. **Each person, once:** click **Turn on automatic updates** when Agram offers it, then **Yes**. After that they get every new version by themselves.

To publish a new version later, run `npm run version:set -- 1.7.0`, add a line for the version in `CHANGES` (in `client/src/components/Launch.jsx`) so people see *What's new*, and merge to `main`.

## Features

- **Ready for rollout:**
  - a *Get your team set up* checklist for admins
  - a ready-made **invite message**
  - **CSV import** from Excel or Google Sheets, with column matching for English and Portuguese headers, DD/MM/YYYY dates, new projects and labels created automatically
  - a **What's new** note after each update, and **Replay the welcome tour** in Settings
  - a warning when someone's app and the team server are on different versions
- **Security:** changing or resetting a password, or deactivating an account, signs out every existing session on every device.

- **Assigning work to others.**
  - The New task dialog has a visible **Assign to…** list showing each person's open and overdue counts, with the **least busy** person marked. You can add an optional **message** that is sent with the notification.
  - An assignment stays **waiting** until the person **accepts** it. They can also **decline** it with a reason, which goes back to the assigner as a comment and a notification. Assigning yourself needs no acceptance.
  - New assignments appear at the top of Home under **New for you**, with Accept and Decline buttons.
  - **Delegated** lists everything you've handed out, grouped by person: waiting, accepted, overdue and completed.
  - **Nudge** sends a reminder notification, at most once an hour per task.
- **Desktop notifications** for new assignments, accept/decline, @mentions, nudges, comments on your work and the morning brief:
  - In the Windows app they are native toasts. The app starts with Windows and stays in the tray, so notifications arrive even when the window is closed.
  - Anything that arrived while you were offline is shown when you reconnect.
  - The browser version asks once for permission.
  - **Settings → Desktop notifications → Send test notification** checks the setup.
- **Reliability:**
  - Daily automatic database backups (the last 14 are kept), plus **Back up now** and **Download a backup** for admins and a database integrity check.
  - **Delete permanently.** Tasks (with subtasks, comments, checklist, time, reminders and notifications), projects (keeping or deleting their tasks), comments, time entries, templates, labels, saved views, Inbox notifications and, for admins, whole accounts. Every delete asks first and lists what will go. Deleted data is overwritten in the database file (`secure_delete`) and the write-ahead log is emptied. Older backups still hold it, so admins can use **Settings → Data safety → Remove deleted items from backups**, which replaces every backup (including the second copy folder) with one fresh backup.
  - Saves are retried automatically after a network blip, and a retried "create" never makes a duplicate task.
  - An offline banner, automatic reconnect and resync, and an error screen with a reload button instead of a blank page.
  - Clean shutdown on restart, and an API test suite that runs on every push.
- **Journey and XP.** Choose one optional Weekly Quest in Achievements and claim a 40 XP bonus for verified work. Completing normal tasks, Focus sessions or a My Day plan is enough; there is no public leaderboard. The Badge Book shows how to earn each badge, and Recent XP explains what earned points. Existing XP and levels are unchanged.
- **My Day planner.**
  - Each morning, pick what you'll do today from smart suggestions (overdue, due today, in progress, urgent) or search for any task.
  - Drag the list into order, and watch your planned hours against an 8-hour day.
  - Anything unfinished carries over to tomorrow automatically.
  - Add tasks from the **My Day** button on any task, or from **Plan my day** on Home.
- **Reminders.** The bell on a task offers in 1 hour, this afternoon, this evening, tomorrow morning, next week, or a custom time. You get a desktop notification when it's due.
- **Templates.** Any task's ⋯ menu has **Save as template**, which keeps its description, priority, project, labels, estimate, checklist and subtasks. Then go to **New task → From a template**, adding a title and assignee if you like.
- **Saved views.** Filter a board or list and click **Save view** to pin it under *Views* in the sidebar. Managers can share views with the whole team.
- **Project overview.** Each project gets an *Overview* tab: a progress ring, a status breakdown, what's coming up in the next 14 days, what's overdue, who's involved, and shared **project notes** (editable by managers).
- **Timeline view.** A Gantt-style view next to Board, List and Calendar. Bars run from start date to due date, grouped by project; drag a bar to reschedule.
- **Focus mode.** Open a task and press **Focus** (or `F`) for a calm, full-screen session: a 25 or 50 minute countdown ring, the task's checklist to tick off, and a big **Mark done**. Time is tracked on the task automatically, and you get a notification when the session ends. **Focus radio** offers 15 instrumental lo-fi tracks: 3 bundled and 12 optional online tracks. It has track controls, mute, and a volume setting that stays on your device. [Music by Purrple Cat, CC BY 4.0](client/public/audio/ATTRIBUTION.md).
- **Profile photos.** Upload one in Settings. It's cropped and resized to 256 px in the app and shown everywhere avatars appear.
- **A welcome tour** for each new person, and a **keyboard shortcuts** sheet (press `?`).
- **A home screen built to motivate.** A friendly greeting and a ring showing progress toward a daily goal of 3 tasks. Your **streak** of working days with at least one task finished. An **Up next** list ranked overdue → due today → in progress → urgent, where one click marks a task done. A **Team wins** feed of what colleagues just finished. Finishing a task sets off a small confetti burst in QueroCura colours, which is switched off for anyone who has reduced motion turned on.
- **Simple navigation.** Home, My work and Inbox; then a Team section with Board, Digest, Insights and People; then Projects. Filters sit behind one **Filter** button and show as removable chips. Phones get a bottom tab bar.

- **Accounts and team.** The first account becomes the admin. Everyone else joins with a team invite code, so the team stays internal. There are three roles: admin, manager and member. Admins can deactivate users, reset passwords and change the invite code.
- **Assign work to anyone.** A task can have several assignees. The person assigned gets a live notification: an in-app toast, a Windows notification and an Inbox entry.
- **Board, list and calendar views.** Drag and drop between status columns or within a column, and drag tasks between calendar days to reschedule them. The list view supports grouping and sorting, plus bulk edits (status, priority, assignee, delete).
- **Advanced task model:**
  - priorities
  - start and due dates
  - labels and projects
  - subtasks and checklists
  - dependencies ("blocked by"), with cycle detection. A blocked task can't be completed, and people get a notification when their task is unblocked.
  - repeating tasks (daily, weekly, monthly). The next copy is created when the current one is done.
  - estimates, a start/stop timer and manual time logs
- **Collaboration.** Comments with `@mentions`, a full activity history per task, a team activity feed, and green dots showing who is online.
- **Dashboard.** Personal focus list, status breakdown, a 14-day created/completed chart, team workload per person and project progress.
- **Summaries & digest.** These are generated by rules on your own team server; no task data is sent to any outside service.
  - **Digest page** for Today / Last workday / This week / Last 7 days: a plain-English team summary, what was completed, what is overdue or at risk, what is blocked or stalled (no movement for 5+ days), unassigned work, and a roll-up per person. **Copy digest** gives a ready-to-paste text version.
  - **Standup notes** for any member: what they did on the previous workday (it says "Since Friday" on Mondays), today's plan ranked by overdue → due today → in progress → priority, and their blockers along with whoever owns the blocking task. **Copy** gives text for chat.
  - **Morning brief**: a notification to every member at a time the admin chooses (default 09:00, weekdays only, set in Settings → Team administration). It lists their plan, due and overdue counts, and where to start. It uses the server's time zone; set `TZ` (for example `TZ=America/Sao_Paulo`) when running the server.
  - **Catch-up summary on every task**: age and time in its current status, owners, due status, progress against the estimate, blockers, who has commented, **unanswered questions**, people who were @mentioned but haven't replied, and a suggested next step.
- **Speed tools:**
  - `Ctrl+K` command palette
  - `N` for a new task
  - `g` then `h`/`y`/`m`/`e`/`a`/`i`/`r`/`d`/`t`/`s` (Home, My Day, My work, Delegated, Team board, Inbox, Digest, Insights, People, Settings) to jump between pages
  - **Smart quick-add**: `Prepare report @maria #ops !high ^fri +onboarding ~2h`
  - **Natural scheduling**: try `Send the deck by tmrw 6pm`, `Deck review kal shaam 3 se 4 baje tak`, or `Réunion demain de 14h à 16h` in the event composer. Agram previews deadlines, ranges, and durations in the team's time zone before saving. Interpretation runs locally; unclear times can be entered manually and automatic dates can be turned off for an individual task.
- **Light and dark themes** in QueroCura navy, teal and mint. Fonts are bundled, so the app works offline from Google Fonts.
- **CSV export** of all tasks.

### Quick-add syntax

| Token | Meaning | Examples |
|---|---|---|
| `@name` | assign (first name, full name without spaces, or email prefix) | `@maria`, `@rahulmehta` |
| `#label` | add a label (a new label is created if needed) | `#ops` |
| `!level` | priority | `!urgent` `!high` `!medium` `!low` (or `!1`–`!4`) |
| `^when` | due date | `^today` `^tomorrow` `^fri` `^3d` `^2w` `^2026-12-24` |
| `+project` | project (matches the start of the name) | `+website` |
| `~hours` | estimate | `~2h`, `~0.5` |

## Reaching the team from anywhere (Tailscale Funnel)

Colleagues work from different networks, so the host laptop is published on the internet with **Tailscale Funnel**. It's free and needs no card. Its address, `https://laptop-n88n18uo.tail37cd2d.ts.net`, is built into the desktop app, and people whose PCs block the app (Smart App Control) can open the same address in a browser.

To set it up on the host (already done):
1. Install Tailscale and sign in.
2. In an administrator Command Prompt, run `"C:\Program Files\Tailscale\tailscale.exe" funnel --bg 4300`.

To change the address later, set the repository variable `XFACTOR_SERVER_URL` and publish a new version.

## Quick start: one office computer hosts the team

No separate server setup is needed. The Agram desktop app can host the team itself.

1. **Get the installer.** Download it from the latest release: <https://github.com/saumit-querocura/saumit-qc-project/releases/latest/download/Agram-Setup.exe>. This link always points to the newest version. Every build is also available from the Actions tab as **Agram-Windows**, together with *How to install Agram.txt*.
2. **Host computer** (for now, your laptop): run the `.exe`. On "No team found yet", choose **Host the team on this computer**. When Windows Firewall asks, allow **Private networks**. Then create the admin account.
3. **Everyone else:** send them the `.exe`. They double-click it (**More info → Run anyway** on the SmartScreen warning), and their app finds the host on the office network automatically. They create an account with the invite code from Settings → Team administration.

How it works:
- The host app runs the team server internally (port 4300, plus UDP 4301 so other apps can find it).
- Colleagues' apps find it by broadcasting on the local network. They remember the team, so if the host's IP address changes they find it again by themselves.
- The host keeps the laptop from idle-sleeping while it hosts. Closing the lid still sleeps it, and colleagues then see "Reconnecting…" until it's back.
- Data and daily backups live in `%APPDATA%\Agram\team-server` on the host. Settings → Team server shows the addresses, so people can also use a browser at `http://<host-ip>:4300`.

Moving to an always-on machine later: copy the `team-server` folder (or a backup) to the new machine, start hosting there (either the desktop app or `server/` with Docker), and colleagues' apps follow automatically because the team ID is the same.

## Updates

The installed `.exe` updates itself. Nobody needs to be sent a new file.

- Agram checks this repository's **GitHub Releases** a little after start-up and then every 4 hours, and downloads a new version in the background.
- A banner offers **Restart now**. Otherwise the update installs when the app next restarts, or by itself when nobody is using it (window hidden, or the PC idle for 30 minutes).
- That includes the host laptop: its team server restarts in a few seconds, and colleagues reconnect automatically.
- **Settings → App version** shows the current version and has a **Check for updates** button.
- The MSIX version doesn't auto-update. Use the `.exe` for that.

**Turning on automatic updates on a PC (once per person).** Agram is signed with QueroCura's own free certificate, which Windows doesn't trust out of the box. Every update's signature is checked strictly before it installs, so each PC has to trust that certificate once:
- After installing, Agram shows **Turn on automatic updates** (also under Settings → App version).
- Clicking it makes Windows ask *"Do you want to install this certificate?"*. Click **Yes**.
- From then on, updates install by themselves.
- If someone clicks No, nothing breaks. They just stay on their current version until they turn updates on.

**One-time setup: the permanent signing certificate.** Every version must be signed by the *same* certificate, or PCs would reject updates. The workflow therefore refuses to publish a release until the certificate is saved in GitHub. On your Windows laptop:

1. Open **PowerShell** and run:
   ```powershell
   $c = New-SelfSignedCertificate -Type Custom -Subject "CN=QueroCura" -KeyUsage DigitalSignature `
        -FriendlyName "Agram signing" -CertStoreLocation Cert:\CurrentUser\My `
        -TextExtension @("2.5.29.37={text}1.3.6.1.5.5.7.3.3","2.5.29.19={text}") -NotAfter (Get-Date).AddYears(10)
   $pw = Read-Host -AsSecureString "Choose a password for the certificate"
   Export-PfxCertificate -Cert $c -FilePath "$HOME\Desktop\xfactor-signing.pfx" -Password $pw
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\Desktop\xfactor-signing.pfx")) | Set-Clipboard
   ```
2. In GitHub, go to the repository → **Settings → Secrets and variables → Actions → New repository secret**:
   - `MSIX_CERT_BASE64`: paste (the text is already on your clipboard)
   - `MSIX_CERT_PASSWORD`: the password you chose
3. Move `xfactor-signing.pfx` off the Desktop into a safe place (a password manager or an encrypted USB stick), then delete the copy. **Keep it private:** anyone with this file and its password can sign programs that PCs trusting QueroCura will accept.

The certificate can only sign programs; it can't issue other certificates. It stays trusted for this user on each PC until removed (`certmgr.msc` → Trusted Root Certification Authorities → QueroCura).

**Publishing a new version:**
1. Raise `"version"` in `desktop/package.json`, for example `1.3.0` → `1.4.0`.
2. Merge to `main`. The workflow builds and signs the installer, then publishes release `v1.4.0` with the update feed (`latest.yml`).

You can also run **Build Windows app** by hand with **Publish a release** ticked. A version that's already released is never published twice, and pushes to other branches only build.

## 1. Run the team server standalone (optional)

The team server is the one shared place where accounts and tasks live. Run it on any always-on machine that everyone can reach: an office PC, a small VM or a cloud host.

**With Node.js 22.13 or newer:**

```bash
cd server
npm install
npm start               # http://localhost:4300
```

To serve the web UI from the same address, also build it once with `npm install --prefix client && npm run build --prefix client`.

**With Docker:**

```bash
docker build -t x-factor .
docker compose up -d        # or: docker run -d --restart unless-stopped -p 4300:4300 -v xfactor-data:/data x-factor
```

Settings (environment variables):

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `4300` | HTTP and WebSocket port |
| `QC_DATA_DIR` | `./data` | Where the SQLite database is stored. **Back this folder up.** |
| `QC_INVITE_CODE` | random | Initial team invite code (admins can change it in Settings) |
| `TZ` | system | Time zone for the morning brief and for daily digest boundaries |
| `QC_DIGEST` | on | Set to `off` to disable the morning-brief scheduler |
| `QC_BACKUPS` | on | Set to `off` to disable automatic daily backups |
| `QC_BACKUP_DIR` | `<data>/backups` | Where backups are written (ideally a different disk) |
| `QC_BACKUP_KEEP` | `14` | How many automatic backups to keep |
| `QC_BACKUP_COPY_DIR` | – | Also copy each daily backup to this folder. Admins can also set it in Settings → Data safety |

**Demo data:** `npm run seed --prefix server` fills an *empty* database with sample people, projects and tasks. The admin login is `admin@querocura.com` / `querocura123`.

> For use outside your office network, put the server behind HTTPS (for example Caddy or nginx with a certificate). The desktop app then connects to `https://tasks.yourdomain…`.

## 2. Sending the installer: certificates and SmartScreen

To let people **install from a single file and start straight away**, two things are needed:

1. **A server address built into the app.** Set the repository variable `XFACTOR_SERVER_URL` (Settings → Secrets and variables → Actions → Variables) to your team server's address, for example `https://xfactor.querocura.com`, or type it when you run the workflow by hand. Every build then connects to that server automatically, and people just sign in.
2. **A signing certificate Windows already trusts.** Windows only installs an `.msix` with a double-click when it is signed by a trusted publisher:
   - **With a trusted certificate** (a commercial code-signing certificate, or Microsoft's Azure Trusted Signing service): send just the `.msix`. People double-click it, click **Install**, and they're in.
   - **With the free self-signed certificate** (the default): Windows refuses a bare `.msix`. Send the whole zip instead, and people run `Install-Agram.ps1` once. It trusts the certificate and installs the app.
   - **Alternative:** the build also produces `Agram-Setup.exe`. It installs with a double-click, but Windows SmartScreen shows "Windows protected your PC" until the publisher is trusted (**More info → Run anyway**).

## 3. Install the Windows app (.msix)

The **Build Windows app (.msix)** GitHub Action builds and signs the package on a Windows runner. It runs on every push that changes `client/` or `desktop/`, and you can also start it from the Actions tab.

1. Open the latest run of the workflow and download the **Agram-Windows** artifact.
2. Unzip it. It contains `Agram-1.1.0-x64.msix`, `Agram-certificate.cer` and `Install-Agram.ps1`.
3. Right-click `Install-Agram.ps1` and choose **Run with PowerShell**. The script trusts the QueroCura certificate on that PC (one admin prompt) and installs the app.
4. Open **Agram** from the Start menu. On the sign-in screen, click **Change** and enter your team server address, for example `http://192.168.1.20:4300`.

### Signing certificate

See **Updates → One-time setup: the permanent signing certificate**. Without those secrets, builds still work but use a throwaway certificate, and no release is published.

If you later buy a commercial code-signing certificate, change `appx.publisher` in `desktop/electron-builder.yml` to match its subject exactly.

To build locally on a Windows machine instead:

```powershell
npm install --prefix client
npm install --prefix desktop
npm run dist:msix --prefix desktop      # output: desktop\release\*.msix
```

### Desktop app behaviour

- Native Windows toast notifications. Clicking one opens the task.
- Closing the window keeps the app in the system tray (**right-click → Quit** to exit), so notifications keep arriving.
- The unread count shows on the taskbar icon.
- Single instance: opening it again brings the existing window forward.

## Development

```bash
npm install --prefix server && npm install --prefix client && npm install --prefix desktop
npm run seed      # optional demo data
npm run server    # API on :4300
npm run dev:client   # Vite dev server on :5173 (proxies /api and /ws to :4300)
npm run desktop   # build the UI and open it in Electron
```

### Project layout

```
server/    Node + Express + node:sqlite + ws (REST API, live updates, auth)
  src/db.js            schema and settings
  src/routes/tasks.js  tasks, checklist, comments, dependencies, time tracking
  src/index.js         auth, users, team, projects, labels, notifications, dashboard, export
  src/digest.js        team digest, standups, task catch-up summaries, morning brief scheduler
  src/backup.js        automatic and on-demand database backups
  src/routes/organize.js  My Day, reminders, templates, saved views, project notes
  test/api.test.js     end-to-end API tests (npm test)
client/    React 19 + Vite UI (shared by browser and desktop)
desktop/   Electron shell, tray, notifications and the electron-builder MSIX config
.github/workflows/build-msix.yml   builds and signs the .msix on Windows
```

Security notes:
- Passwords are hashed with bcrypt.
- Sessions use signed JWTs that last 30 days.
- The sign-in and sign-up endpoints are rate-limited.
- In the desktop app the UI runs with context isolation and a sandbox, and gets only a small set of desktop features through the preload script.

## Restoring a backup

Backups are per team, in `data/backups/team-<id>/`.

1. Stop the server.
2. Copy the backup you want, for example `data/backups/team-1/xfactor-t1-auto-….db`, over `data/teams/1.db`. Delete `1.db-wal` and `1.db-shm` if they exist.
3. Start the server again. Accounts and memberships are in `data/accounts.db`, which is not affected.

## Going to production

See [`store/PRODUCTION.md`](store/PRODUCTION.md): hosting, settings, encrypted off-site backups and restores, the private status page, privacy (LGPD/GDPR) and what is still to do.
