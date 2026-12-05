# Enterprise setup: review before provisioning

Enterprise setup turns the version 2 smart questionnaire into a reviewable organisation draft, not an applied tenant. An active Enterprise workspace administrator can open **Settings → Enterprise setup**. Enterprise administrators with an existing early-access workspace can select Enterprise under **Settings → Plans & access** before opening the questionnaire. Neither action starts billing.

The questionnaire includes exact licensed seats, industry, regional needs, structure and depth, onboarding, workflows, reporting, branding, identity, migration, infrastructure, support, launch timing and per-connector follow-ups. A draft shows one of five proposed organisation patterns, an industry starter, workflow stages, release-readiness labels, membership policy and connector approval gates. Download the draft as JSON if it needs to be reviewed outside the app. A preview does not persist answers. Saving explicitly stores one current draft in that workspace, visible to its Enterprise admins. Do not enter secrets. Discarding removes the saved answers and approval without deleting previously applied labels. The blueprint is not a quote; even previously agreed commercial assumptions are not used to bill or set a customer price.

## API and boundary

- `GET /api/enterprise-blueprint/questionnaire` returns the versioned field catalogue.
- `POST /api/enterprise-blueprint/preview` uses that schema and accepts only `schemaVersion`, `questionnaireVersion`, `answers` and `connectors`.
- Both require the normal signed-in workspace session, explicit positive `X-Team`, active membership and that workspace's admin role and Enterprise plan. Personal spaces, other plans and other tenants are denied. All blueprint endpoints are no-store. The server rejects incompatible schema versions, unexpected keys, invalid seat counts, repeated choices and mismatched connector follow-ups.
- Preview is deterministic. It does not mutate databases, contact connectors, grant access, open a subscription, or create users, roles, workspaces or tasks. Repeat previews do not create tenant records.
- Proposed roles and tree positioning confer no visibility. Existing delegation, separate membership, authentication and Enterprise workspace XP rules are unchanged. Suggested approval stages are not automatic workflow enforcement.

## Review and apply a supported change

1. Generate a preview and choose **Save blueprint draft**. The revision prevents overwriting someone else’s edits.
2. Review the scope of the proposed **starter task labels**. Existing names are kept without changing colour or usage.
3. **Approve label changes** records the exact diff and does not create labels.
4. Choose **Create starter labels**. If the label diff changed since approval, reload and review it again. Replaying the exact approved revision cannot create duplicates.
5. Saved revisions and changes are audited. A revised draft clears its approval. Discarding clears the saved draft, never applied labels or unrelated workspace state.

Endpoints are `GET/PUT/DELETE /api/enterprise-blueprint/saved` and `POST /api/enterprise-blueprint/saved/approve` or `/apply`, under the same explicit Enterprise-admin and no-store restrictions as preview. The current revision must match; approvals additionally carry the exact label diff. Apply commits label additions, revision and audit atomically before notifying connected clients.

## Separate implementation gate

Before expanding beyond labels, require action-specific review and version-bound changes, then test idempotent creation, rollback, permissions, audit, ownership, tenant isolation and invalid child topology. Revalidate actual capabilities at application time. Department reporting, advanced hierarchy administration, role templates, SSO, automated provisioning and external connector activation are separate work. The UI does not imply that these have shipped.
