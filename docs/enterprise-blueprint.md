# Enterprise setup: review before provisioning

This first release turns the version 2 Enterprise smart questionnaire into a draft, not an applied tenant. An active Enterprise workspace administrator can open **Settings → Enterprise setup**. Enterprise administrators with an existing early-access workspace can select Enterprise under **Settings → Plans & access** before opening the questionnaire. Neither action starts billing.

The questionnaire includes exact licensed seats, industry, regional needs, structure and depth, onboarding, workflows, reporting, branding, identity, migration, infrastructure, support, launch timing and per-connector follow-ups. A draft shows one of five proposed organisation patterns, an industry starter, workflow stages, release-readiness labels, membership policy and connector approval gates. Download the draft as JSON if it needs to be reviewed outside the app. Form responses are temporary on the page; the server does not persist them or store secrets. The blueprint is not a quote; even previously agreed commercial assumptions are not used to bill or set a customer price.

## API and boundary

- `GET /api/enterprise-blueprint/questionnaire` returns the versioned field catalogue.
- `POST /api/enterprise-blueprint/preview` uses that schema and accepts only `schemaVersion`, `questionnaireVersion`, `answers` and `connectors`.
- Both require the normal signed-in workspace session, explicit positive `X-Team`, active membership and that workspace's admin role and Enterprise plan. Personal spaces, other plans and other tenants are denied. All blueprint endpoints are no-store. The server rejects incompatible schema versions, unexpected keys, invalid seat counts, repeated choices and mismatched connector follow-ups.
- Preview is deterministic. It does not mutate databases, contact connectors, grant access, open a subscription, or create users, roles, workspaces or tasks. Repeat previews do not create tenant records.
- Proposed roles and tree positioning confer no visibility. Existing delegation, separate membership, authentication and Enterprise workspace XP rules are unchanged. Suggested approval stages are not automatic workflow enforcement.

## Separate implementation gate

Before implementing an apply path, define an approved admin/customer review and version-bound draft, then test idempotent creation, rollback, permissions, audit, ownership, tenant isolation and invalid child topology. Revalidate actual capabilities at application time. Department reporting, advanced hierarchy administration, role templates, SSO, automated provisioning and external connector activation are separate work. The UI does not imply that these have shipped.
