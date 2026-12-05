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

## Not yet entitled or launched

The account plan model is not yet a separate one-person workspace onboarding
flow. Personal view/automation limits, academic group limits, seat definitions,
billing, custom fields, tier-specific storage/history windows, corporate
provisioning, contractual support, and every unimplemented capability in the
commercial roadmap still require independent implementation and qualification.
Avoid claiming an entitlement is available simply because a proposed tier lists it.
