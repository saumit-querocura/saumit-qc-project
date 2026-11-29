# QueroCura Tasks

QueroCura Tasks is the internal task-management and organising app for the **QueroCura main team**. It uses the colours, fonts and logo from querocura.com. Everyone who signs in is a member of the main team, and anyone can create work and assign it to anyone else. Changes show up for everyone straight away.

It ships as a **Windows `.msix` desktop app**. The same UI also runs in any browser.

```
┌──────────────────────┐        ┌───────────────────────────────┐
│ Windows app (.msix)  │──┐     │  Team server (server/)        │
│ Electron + React UI  │  ├────▶│  REST API · WebSocket live     │
└──────────────────────┘  │     │  sync · SQLite database        │
┌──────────────────────┐  │     │  also serves the web UI        │
│ Browser (optional)   │──┘     └───────────────────────────────┘
└──────────────────────┘
```

## Features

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
- **Speed tools:**
  - `Ctrl+K` command palette
  - `N` for a new task
  - `g` then `d`/`m`/`a`/`i`/`t`/`s` to jump between pages
  - **smart quick-add**: `Prepare report @maria #ops !high ^fri +onboarding ~2h`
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

## 1. Run the team server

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
docker build -t querocura-tasks .
docker run -d -p 4300:4300 -v querocura-data:/data --name querocura-tasks querocura-tasks
```

Settings (environment variables):

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `4300` | HTTP and WebSocket port |
| `QC_DATA_DIR` | `./data` | Where the SQLite database is stored. **Back this folder up.** |
| `QC_INVITE_CODE` | random | Initial team invite code (admins can change it in Settings) |

**Demo data:** `npm run seed --prefix server` fills an *empty* database with sample people, projects and tasks. The admin login is `admin@querocura.com` / `querocura123`.

> For use outside your office network, put the server behind HTTPS (for example Caddy or nginx with a certificate). The desktop app then connects to `https://tasks.yourdomain…`.

## 2. Install the Windows app (.msix)

The **Build Windows app (.msix)** GitHub Action builds and signs the package on a Windows runner. It runs on every push that changes `client/` or `desktop/`, and you can also start it from the Actions tab.

1. Open the latest run of the workflow and download the **QueroCura-Tasks-Windows** artifact.
2. Unzip it. It contains `QueroCura-Tasks-1.0.0-x64.msix`, `QueroCura-Tasks.cer` and `Install-QueroCuraTasks.ps1`.
3. Right-click `Install-QueroCuraTasks.ps1` and choose **Run with PowerShell**. The script trusts the QueroCura certificate on that PC (one admin prompt) and installs the app.
4. Open **QueroCura Tasks** from the Start menu. On the sign-in screen, click **Change** and enter your team server address, for example `http://192.168.1.20:4300`.

### Signing certificate

The workflow only creates a self-signed `CN=QueroCura` certificate when no certificate secret is set, and then it creates a **new one on every build**. Each installer only trusts the certificate it was shipped with, so updates on the same PCs work more smoothly with one permanent certificate:

1. On Windows, create a certificate once:
   ```powershell
   $c = New-SelfSignedCertificate -Type Custom -Subject "CN=QueroCura" -KeyUsage DigitalSignature `
        -CertStoreLocation Cert:\CurrentUser\My -TextExtension @("2.5.29.37={text}1.3.6.1.5.5.7.3.3","2.5.29.19={text}") `
        -NotAfter (Get-Date).AddYears(5)
   Export-PfxCertificate -Cert $c -FilePath querocura.pfx -Password (Read-Host -AsSecureString "Password")
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("querocura.pfx")) | Set-Clipboard
   ```
2. In the GitHub repository settings, add two Actions secrets: `MSIX_CERT_BASE64` (the copied text) and `MSIX_CERT_PASSWORD`.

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
client/    React 19 + Vite UI (shared by browser and desktop)
desktop/   Electron shell, tray, notifications and the electron-builder MSIX config
.github/workflows/build-msix.yml   builds and signs the .msix on Windows
```

Security notes:
- Passwords are hashed with bcrypt.
- Sessions use signed JWTs that last 30 days.
- The sign-in and sign-up endpoints are rate-limited.
- In the desktop app the UI runs with context isolation and a sandbox, and gets only a small set of desktop features through the preload script.
