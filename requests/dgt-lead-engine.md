# DGT Lead Engine — owner's requested scope

## Latest owner clarification — supersedes the draft-only product goal below

The owner already built the original system and wants it reused, not rebuilt. Locate its source and inspect it before implementing replacements. The intended workflow is generating leads, automatically generating emails targeted to each company, and sending actual emails. Each customer connects their own sending account.

Use free lead sources only. The owner declined Apollo and does not want reliance on third-party companies that will require payment later. Do not connect Apollo, transfer credentials/customer data, or send messages while locating and reviewing the original implementation.

The sections below preserve the earlier handoff, not proof that the original source was transferred.

Build in this existing project; do not create a duplicate product. DGT Destination owns the product and must be able to retain portable source and host it elsewhere.

## Required vertical slice

- Mobile-friendly commercial SaaS for independent business customers.
- Registration/login and isolated workspaces, owner/editor/viewer access.
- Business profile with optional website, description, services and ideal customers.
- Working description-based Analyse business, reviewable industries/keywords/UK-US regions.
- Manual and user-provided CSV leads only; no invented real contacts.
- Public general inbox, source URL, evidence, service fit, quality reasons, location, status and provenance.
- Deduplication, review/qualification, dashboard, CSV/JSON export.
- Draft campaign preview/history; opt-outs/suppression, audits, privacy/legal settings and retention/deletion.
- Sanitized legacy CSV dry-run and explicit confirmation, with original Termux/Ubuntu untouched.
- Tests for tenant separation, no-website analysis, imports/dedup and suppression.

## Non-negotiable boundaries

- No live customer data/code/credentials imported from the old installation.
- No sending, scraping against third-party terms, paid external API requirements, live billing or publishing.
- Pricing stays clearly labelled mock until a separately authorised billing phase.
- No compliance certification claims.
- No Replit-specific core business API dependency; conventional environment config, externally hostable PostgreSQL, migrations, storage interfaces.
- README must cover local/generic VPS/Docker operation, authorised private GitHub sync, pg_dump/restore, record exports and DNS/domain transfer.
- Identity-provider users/secrets are separate from source/database exports; explain that dependency honestly.

## Request: automatic analyse, draft and send (2026-11-18)

Owner wants the site to: (1) analyse the client's website or product, (2) generate bespoke emails for each email address the site finds, (3) send them to the found addresses, all remotely (no manual copy/paste). Sending method question (customer's own mailbox via SMTP vs own mail server) was not answered; planned default is customer's own SMTP mailbox. Related existing tasks: drafts (#9), sender approval and sending (#10), OSM import (#8).

## Request: competitor research (2026-11-18)

Before continuing, establish what sets DGT Lead Engine apart: research similar companies, find where they fail, and show how DGT does better.

## Progress: tailored drafting (step A of email plan) built in Replit (2026-11-18)
"Suggest a tailored draft" on the Campaigns page, built from business profile + one qualified lead's reviewed notes; free, built-in, nothing sent. Not yet pushed to GitHub or applied to the owner's phone (awaiting owner approval to push). Next: step B (mailbox connection and approval by hash), then step C.
