# Agram plan foundation

This change separates a person's account plan from the active workspace's plan.
It introduces no checkout, payment details, global change to customers' plans,
or default seat/storage/minute limits. Unclassified workspaces keep their
old behavior until an authorized host operator explicitly classifies them.

## Read model

Signed-in clients use `GET /api/plans/me` for the personal scope, active
workspace scope (if any), and no-billing early-access status. `GET
/api/bootstrap` includes `workspace_plan`. WebSocket `workspace:plan`
provides the workspace snapshot on connection and refreshes it through the
existing heartbeat when an external operator changes the plan. The server's
protected actions use the latest persisted plan rather than the client snapshot.

Free Personal is the baseline account plan. A personal entitlement can be set
to Personal Premium by a trusted host operator, but Student is never
self-selected or set by that tool: it requires a currently approved, unexpired
student-verification record. The program works safely when that separate
verification table has not yet been deployed.

## Enforced now

- **Journey** awards and reads are allowed in explicitly classified Teams and in
  existing unclassified workspaces; Teams Pro, Business and Enterprise have
  no awards, ranks, levels, XP-linked achievements or Journey summaries. The
  historical workspace ledger is kept privately. If eligibility is restored,
  earlier eligible points return; completions carried out during the pause
  cannot be reopened and rewarded later. Focus sessions that overlap the
  pause remain non-rewardable. Ordinary task progress and time tracking keep
  working.
- **Branding** requires Teams Pro or higher in plan-classified workspaces.
  Workspace administrators still need their regular role permission.
  Downgrading stops editing branding but preserves the existing brand and data.
- **Delegation** in classified team workspaces is limited to active workspace
  members. In the current role model, the `manager` role is the workspace lead;
  neither `manager` nor `admin` can be newly delegated a task there. People may
  still assign themselves; a lead can be assigned work as a member in another
  workspace. Historic assignments are retained. Imports and repeated tasks omit
  newly ineligible recipients without deleting records.
- Core authentication, data access/export/deletion and authorization are
  unchanged by plans. Plan entitlements can never make someone a team member,
  bypass two-factor workspace policy, grant a role, or approve Student status.

## Staged operator use

Run the operator commands on the trusted host, using a known workspace UID and
absolute path to the existing data directory. Back up SQLite databases before a
binary upgrade. No bulk default classifications are performed.

```text
node server/src/plan-operator.js workspace <immutable-workspace-uid>
node server/src/plan-operator.js workspace <immutable-workspace-uid> teams-pro
node server/src/plan-operator.js workspace <immutable-workspace-uid> teams
node server/src/plan-operator.js workspace <immutable-workspace-uid> legacy
node server/src/plan-operator.js personal <account-id> personal
```

Changing a workspace's plan is audited in its own database. A plan downgrade
neither deletes files nor rewrites historical role/XP data. Old clients should
be updated to consume the new bootstrap fields and the disabled Journey
response before advanced tiers are provisioned.

## Personal workspace access

Each account can create one owner-only Personal space from the workspace chooser.
It cannot be invited into, and nothing reclassifies an existing workspace.
Free Personal includes tasks, reminders, calendar, board, notebooks, Journey, and
a local Focus timer. In a private Personal space, Personal Premium and verified
Student unlock timeline, adding dependencies, and logging or starting tracked
time. Downgrading preserves existing earned XP, stored time, and dependencies;
the owner can stop an existing timer and remove old records.

Personal Premium and verified Student also have private Insights for the last
7 or 30 local calendar days. Counts and time come from existing completed tasks
and finished time logs; upcoming and overdue lists point to actual tasks.
Personal Insights also explains deadline pressure from real elapsed time and progress, and flags missing planning details. It is not a predicted completion date. Free Personal keeps its basic Insights and no Personal metric reads team data.

## Organization features in this release

- Teams Pro, Business, and Enterprise: weekly availability and assigned-estimate
  views in Insights, plus typed custom fields in the task drawer. Admin and
  manager capacity edits and admin field definitions are role checked. Field
  values survive plan changes; archived tasks and unknown estimates are handled
  distinctly. Both features require an explicitly classified workspace.
- Teams Pro and higher: a workspace admin can enable a rule to add an existing
  label or set priority when a task moves to a specific status. Rules are
  audited, apply only to future moves and pause during downgrades.
- Business and Enterprise: bulk employee invitation preview, issuance, and
  revocation in Settings. Individual codes expire after seven days, require
  mailbox ownership, and add members only. Workspace admins share the codes;
  Agram does not automatically mail the invitation list.

## Not yet entitled or launched

Personal automation limits, academic group limits, seat definitions,
billing, custom role templates, tier-specific storage/history windows, corporate
provisioning, contractual support, and every unimplemented capability in the
commercial roadmap still require independent implementation and qualification.
Avoid claiming an entitlement is available simply because a proposed tier lists it.

## Early access: self-service, not billing

Set `QC_EARLY_ACCESS_PLAN_SELECTION=on` for an installed build with the new picker.
One free choice is required in the app when an account has no explicit choice.
Anyone signed in can choose their own Free Personal, Personal Premium, or
Student plan. Only an active admin can choose Teams, Teams Pro, Business, or
Enterprise for the workspace they are administering. Upgrades never grant a
team role or bypass email confirmation, two-step sign-in, or membership policy.

Student is a provisional product entitlement in this mode, not completed
verification. Photo capture is disabled while self-service early access is on.
Turning off self-service stops provisional Student entitlement without deleting
existing manual approvals or submitted records. Existing stored work and
workspace membership are kept on all plan changes. No payment details or
subscription are created by either chooser.

### One-time sign-out safety gate

The rollout does not itself end sessions. The separate operator utility
`node server/src/early-access-session-reset.js --preview` reports anonymous
totals for the existing absolute `QC_DATA_DIR`, without revoking sessions.
Only consider its apply command after the picker is live and a test account can
re-authenticate. Older clients treat the next unauthorized response as sign-out
and clear their device's queued offline writes. Before using it, confirm a
maintenance window and make sure users have synced work on every device.
The one-time command never changes passwords, team roles, or stored tasks and
does not revoke any fresh sessions created after it completes.
