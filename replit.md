# DGT Lead Engine

DGT Destination's portable B2B prospect research and outreach-management SaaS foundation.

## Standing product constraints

- The owner clarified that they already built the original system. Locate and inspect that implementation before proposing replacement functionality or rebuilding it.
- Use free lead sources only. The owner rejected Apollo and reliance on third-party companies that would require later payments.
- The intended outcome is lead generation, company-targeted email generation and actual email delivery, with each customer connecting their own sending account. Do not treat CSV exports/drafts as fulfilment of that outcome. Do not send messages during inspection.

- Keep work in this existing product; do not create duplicate apps.
- Owner control and ability to leave Replit are requirements, not optional documentation.
- Core business logic must remain portable: standard TypeScript/Express/React/PostgreSQL with `DATABASE_URL`, generic environment configuration and reviewed SQL migrations.
- No live email sending, real billing, paid external APIs or publishing without separate explicit approval.
- Never invent real contacts. Imports/manual public general-business details only; fictional demonstration data must be clearly labelled and separate from authenticated data.
- Keep the original Termux/Ubuntu installation untouched. No old customer data/code/credentials were imported.
- Save the owner's requests under `requests/`.
- Do not claim legal compliance certification.

## Run and verification

- Managed API workflow: `artifacts/api-server: API Server`.
- Managed web workflow: `artifacts/dgt-lead-engine: web`.
- `pnpm run typecheck` checks all packages.
- `pnpm --filter @workspace/api-server test` runs local rules/security and PostgreSQL synthetic tenant tests (development/test DB only).
- `pnpm --filter @workspace/api-spec codegen` regenerates API hooks and validation.
- `pnpm --filter @workspace/db push` applies development schema changes.
- Managed production uses platform publish-time schema management; no application startup DDL.
- `migrations/` provides reviewed SQL for a fresh generic-host database, never run automatically.

## Important references

- `README.md`: local/VPS/Docker hosting, source/private GitHub sync, provider dependency caveats, PostgreSQL backup/restore, record export and DNS cutover.
- `requests/dgt-lead-engine.md`: saved original scope and boundaries.
- `lib/api-spec/openapi.yaml`: API contract.
- `lib/db/src/schema`: PostgreSQL schema.
- `artifacts/api-server/src/domain`: business rules and membership-scoped transactions.
- `artifacts/api-server/src/connectors`: worker/storage contracts; outbound gate always refuses.

## Security and data model decisions

- Authentication is Clerk, isolated behind standard SDK/middleware. Managed identities are not part of source or PostgreSQL exports; transfer requires a separate verified provider plan.
- Membership resolves the workspace from the authenticated subject. No private endpoint trusts a client tenant ID.
- Each workspace stores a versioned JSONB research document; memberships/invites are relational. Transactions lock the workspace document to avoid import/update races. Large-scale pagination/normalisation is a future capacity change.
- Suppression hashes survive lead deletion and retention, but whole-workspace deletion explicitly erases the tenant including opt-outs.
- Retention runs on access; inactive-tenant scheduled purge, distributed rate limiting and real sending/billing are not implemented.
- CSV input is transient; no raw file uploads are persisted.
