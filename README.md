# DGT Lead Engine

A portable B2B prospect-research and outreach-management foundation for **DGT Destination**.

**This is a new implementation in this project, not an import of the old Termux/Ubuntu system. No customer records, email credentials or old source code have been transferred. Nothing sends email, charges a customer or publishes automatically.**

## Mailbox connection (sending is not switched on yet)

Settings has an owner-only **Email sending: your mailbox** panel. Each workspace saves its own SMTP details; the password is encrypted (AES-256-GCM, bound to the workspace) with `MAIL_ENCRYPTION_KEY` (64 hex characters; create with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`). Apply `migrations/005_mailbox.sql` after 001-004. Only public mail servers on ports 25/465/587/2525 are accepted (private and internal addresses are refused); port 465 uses implicit TLS and the others require STARTTLS. The owner proves the mailbox by receiving a 6-digit code at their own address (10-minute expiry, 5 tries, one send per minute). Saved campaigns can then be **approved**: the approval stores a hash of the exact subject and body and is invalid after any edit. No email is sent to any lead; live sending is still not implemented.

## What works

- Clerk registration, email verification and login; automatic empty private workspace for each new account.
- Owner, editor and read-only viewer roles with server-side authorisation. Owners create one-use team join codes, valid for 24 hours, and revoke members. A code is a credential: share it privately. No invitation emails are sent. Joining only works from an empty workspace and never merges business data.
- Save a business name, optional website, location, description, services and ideal customers. **Save & analyse** produces editable industry, keyword and UK/US suggestions even with no website.
- Analysis is a transparent local rules engine, not an AI or web-research claim. It reads the saved description, services and ideal-client text. It does not fetch websites, buy data or discover contacts.
- Manual leads and CSV import with dry-run, explicit confirmation, row errors, deduplication and suppression checks. All imports enter review. No real contacts are seeded; the public preview has labelled fictional `.example` companies only.
- Evidence, source, provenance timestamp, location, service fit, legal-basis review and explainable quality score. Scores measure supplied evidence/completeness and targeting match, **not independent verification**.
- Qualification/rejection, external-contact history, draft campaign preview, opt-outs, audit history, CSV lead export and versioned JSON workspace export.
- Campaign activity can be explicitly recorded as **externally sent** only for outreach the user says already happened elsewhere. It requires a note and typed confirmation, rechecks suppression/qualification, updates recipient contact history and never sends a message.
- Owner privacy settings, retention, record deletion and whole-workspace deletion.
- Sanitized legacy CSV migration interface. Dry-run does not persist lead rows; confirmation imports only valid non-duplicate, non-suppressed rows and reports every skipped category.
- Pricing is illustrative mock UI, not billing or a payment entitlement system. Everyone currently receives the prototype features. No paid integrations are required.

## Start using the app

1. Create an account and verify your email, then open your workspace.
2. Open **Business**, describe what you do and who you help, then choose **Save & analyse**. Website is optional.
3. Review the industries, keywords and regions. Edit and confirm them.
4. Open **Find Leads**. Add public business information manually or import your own lawfully sourced CSV.
5. Run the CSV preview, check invalid/duplicate/suppressed counts, then type `IMPORT` and confirm.
6. Review evidence, source and lawful basis. Qualify suitable prospects, reject others or suppress opted-out addresses.
7. Export your research, or select qualified prospects to save an outreach **draft**. Preview only; there is no Send button or sending endpoint.

CSV columns:

```csv
company,email,website,location,industry,sourceUrl,serviceFit,evidence,legalBasis
Fictional Example Hotel,info@hotel.example,https://hotel.example,"London, United Kingdom",Hospitality,https://hotel.example/about,Corporate travel support,Demonstration only - supplied evidence must be reviewed,not_assessed
```

Use `not_assessed`, `legitimate_interest_review` or `consent_recorded`. Marking a basis is the customer's record, not legal verification. Email may be empty when unknown. Named-person addresses and common personal email providers are refused in this first slice; use public general inboxes such as `info@business.example`. `company` is the only mandatory CSV header; omitted other values are blank/default. Prefer the full template. Up to 1 MB and 1,000 rows per import; 10,000 leads per workspace. Existing rows are never overwritten. Matching email (case-insensitive), website domain, or company+location means duplicate. Do not put real customer data in repository sample files.

## Ownership and the exit strategy

The application source, SQL migration, environment template and hosting recipe are in this repository. Core business logic uses React, TypeScript, Express, standard PostgreSQL (`pg`/Drizzle), Zod and Node. It does not call Replit APIs or require Replit-hosted workers/storage. The development preview and editor tools are optional tooling, not runtime business dependencies.

Node packages are marked private and the application metadata is `UNLICENSED` (not offered as an open-source package). This does not set GitHub repository visibility: the owner must explicitly choose a private repository. Third-party packages keep their own licences and trademarks; review those separately. Repository access, hosting accounts and domain registration should remain under the owner's control.

Keep this repository in an **owner-controlled PRIVATE GitHub repository**, and keep database backups separately. Code and Git history **do not include the database rows, credentials, domain registration or identity-provider user store**.

### Private GitHub sync, only after the owner authorises it

No repository has been connected and nothing has been pushed. The owner should authorise GitHub in Replit's Git pane, create/select their own private repository, review the diff for sensitive data, then commit and push. Replit's documented Git pane supports this: https://docs.replit.com/features/workspace-tools/git-interface

Equivalent commands on an authorised developer machine:

```sh
git status
git remote -v
# Only if origin does not already exist:
git remote add origin git@github.com:YOUR-OWNER/YOUR-PRIVATE-REPO.git
git add .
git diff --cached
git commit -m "Build portable DGT Lead Engine foundation"
git push -u origin HEAD
```

Never put a GitHub token in a command, file or remote URL. Use SSH or your credential manager. Confirm the repository is **private before pushing**. Commit/push reviewed changes after each meaningful work session and pull before editing elsewhere. Check the private remote contains the latest commit. Keep `.env`, database dumps and private imports out of Git. A ZIP download is also possible but does not replace regular Git sync or database backup.

### Authentication is a separate dependency — plan its transfer

This prototype uses Clerk, provisioned through Replit, rather than insecure home-grown passwords. The application uses standard Clerk React/Express SDKs, with the provider-specific identity bridge limited to authentication middleware and frontend setup. Business tenancy belongs to PostgreSQL, not Clerk organisations.

**Do not assume managed Clerk users, passwords, settings or keys transfer with the code or database.** Before leaving, establish an owner-controlled Clerk account/instance or another standard identity provider, arrange permitted user migration with the identity provider, and preserve subject IDs or perform an explicit verified identity-to-membership mapping. If passwords cannot transfer, use an agreed reset/reenrolment process. Never grant a role just because an unverified email matches. Test with non-production users first. Obtain the required provider credentials securely; do not copy live secrets into Git.

For an external owner-controlled Clerk instance set its normal `CLERK_SECRET_KEY`, `CLERK_PUBLISHABLE_KEY` and public `VITE_CLERK_PUBLISHABLE_KEY`; configure the new domain and callback URLs with Clerk. Set `AUTH_FRONTEND_ORIGIN` to that instance's exact HTTPS frontend API origin so the generic host's Content-Security-Policy permits the SDK. Leave `VITE_CLERK_PROXY_URL` empty for standard Clerk DNS/domain setup. The included `/api/__clerk` proxy is the current managed setup's compatibility layer, not a required business dependency. Rebuild the frontend when public Clerk configuration changes.

### Self-hosted login (no outside company)

Set `AUTH_PROVIDER=local` and `VITE_AUTH_PROVIDER=local`, then apply `migrations/004_local_auth.sql` after migrations 001-003. Accounts are email + password stored in your PostgreSQL: passwords are kept only as salted scrypt hashes, sessions are random tokens stored hashed, delivered in an HttpOnly SameSite=Lax cookie (Secure when served over HTTPS) that lasts 14 days, and sign-in/sign-up are rate-limited per address and per email. Cross-site writes are refused by the existing Origin check. Each account gets its own isolated workspace. Set `ALLOW_SIGNUP=false` to close registration after you have created your accounts.

There is no emailed password reset (nothing here sends email). The owner resets a password on the server:

```sh
DGT_NEW_PASSWORD='a-new-long-password' pnpm --filter @workspace/api-server run auth:set-password -- --email=person@example.com
```

Local accounts are separate from Clerk accounts: switching between them creates new empty workspaces; it does not move existing workspaces. Two-factor login, Google sign-in and emailed verification are not included.

## Run locally without Replit

Requirements: Node 24, pnpm 10.26.1, PostgreSQL 15+ and a configured owner-controlled Clerk development instance. Standard PostgreSQL can be local or hosted anywhere via `DATABASE_URL`.

```sh
corepack enable
corepack prepare pnpm@10.26.1 --activate
pnpm install --frozen-lockfile
cp .env.example .env
# Fill .env privately. Create an empty PostgreSQL database first.
# Load .env into the current shell using your normal secret/environment manager.
set -a; . ./.env; set +a
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/001_initial.sql
pnpm run typecheck:libs
```

During local development use one origin via a normal reverse proxy. Run the API on port 5000 and Vite on port 5173 in separate terminals:

```sh
# terminal 1, after loading .env
PORT=5000 pnpm --filter @workspace/api-server dev
# terminal 2, after loading .env
PORT=5173 BASE_PATH=/ pnpm --filter @workspace/dgt-lead-engine dev
```

Route `/api` to `http://127.0.0.1:5000` and `/` to `http://127.0.0.1:5173` with Caddy/nginx; keep `APP_ORIGIN` equal to the browser origin (for example `http://localhost:8080`). Forward the original Host and scheme. Do not enable permissive cross-origin access or put backend URLs into browser code. Alternatively build and use the single-server recipe below, which needs no second server.

Tests (use a development/test database only; tenant tests create and remove synthetic workspaces):

```sh
pnpm run typecheck
pnpm --filter @workspace/api-server test
```

The authenticated customer journey also has a real-browser regression test. Start the web and API preview workflows, then run:

```sh
pnpm --filter @workspace/dgt-lead-engine test:e2e
pnpm --filter @workspace/dgt-lead-engine typecheck:e2e
```

It requires development Clerk test keys, the development database, and Chromium. The test uses Clerk's reserved `+clerk_test` addresses, verification code, and official Playwright testing token; it removes its synthetic accounts and workspaces afterward. The default browser URL is `http://localhost:80`; set `DGT_E2E_BASE_URL` to override it. Do not point the test at a production environment.

## Generic VPS production build

This is a hosting recipe, not permission to publish. Review security and legal readiness before handling real customers.

```sh
# Install as above. Supply real secrets through the host's secret manager.
pnpm run typecheck:libs
pnpm --filter @workspace/api-server build
PORT=8080 BASE_PATH=/ pnpm --filter @workspace/dgt-lead-engine build
# Apply reviewed SQL migrations separately on a NEW generic PostgreSQL host.
NODE_ENV=production PORT=8080 SERVE_WEB=true \
  RATE_LIMIT_STORE=postgres TRUST_PROXY=127.0.0.1,::1 \
  APP_ORIGIN=https://leads.YOUR-DOMAIN.example \
  node --enable-source-maps artifacts/api-server/dist/index.mjs
```

Before starting, apply `migrations/002_shared_rate_limits.sql` after the baseline migration using the owner's PostgreSQL migration process. Use systemd or your process supervisor; terminate HTTPS with nginx/Caddy and proxy to `127.0.0.1:8080`. Restrict direct server access and set `TRUST_PROXY` to the exact proxy IP addresses or CIDRs (comma-separated); production rejects hop counts, hostnames and wildcard trust. Preserve Host and `X-Forwarded-Proto`; strip untrusted forwarding headers at the edge. The Node server binds the host-provided `PORT`. `PUBLIC_DIR` can override the static file path. Use least-privilege database credentials, encrypted connections on remote networks, provider-supported secure sessions and secure backups. The development workspace uses managed preview routing automatically.

### Shared production rate limits

Local development defaults to Express's in-memory rate-limit store. Production must set `RATE_LIMIT_STORE=postgres`, configure `TRUST_PROXY` with explicit trusted proxy IPs/CIDRs, and apply `migrations/002_shared_rate_limits.sql` after the baseline migration. All API instances must use the same owner-controlled PostgreSQL database. The API checks the shared table before listening and exits rather than silently falling back to per-process limits if the database/table is unavailable. The general API limiter is keyed by trusted client IP; the authenticated workspace limiter is keyed by the verified Clerk user ID and keeps accounts' counters separate. The store hashes keys before persisting them.

The PostgreSQL-backed integration test uses two independent HTTP server instances and requires the shared-rate-limit migration to have been applied to the development/test database:

```sh
pnpm --filter @workspace/api-server test
```

Optional Docker on **your own host** (not needed or run here):

```sh
docker build --build-arg VITE_CLERK_PUBLISHABLE_KEY=YOUR_PUBLIC_KEY -t dgt-lead-engine .
docker run --rm --env-file .env.production -e NODE_ENV=production \
  -e PORT=8080 -e SERVE_WEB=true -p 127.0.0.1:8080:8080 dgt-lead-engine
```

The publishable key is public; the secret key must only be a runtime secret. Set `APP_ORIGIN`, `DATABASE_URL` and Clerk server keys in `.env.production` privately. The recipe retains dependencies for reliability and is not size-optimised; pin/rebuild base images and audit dependencies before production. No migrations or dumps run at application startup.

## PostgreSQL migrations, backup and restore

`migrations/001_initial.sql` is the baseline for a fresh generic PostgreSQL database. Apply each later numbered migration once, in order, using `psql -v ON_ERROR_STOP=1`, and record applied versions in your hosting release process. Test migrations against a disposable restored copy before the live database. Do not reapply baseline scripts as a substitute for incremental upgrades.

In this Replit development environment Drizzle schema changes use `pnpm --filter @workspace/db push`; managed production schema changes, if the owner ever chooses to publish, use the platform's publish-time schema workflow. The generic SQL instructions below apply to owner-managed PostgreSQL; they do not install a custom migration runner on managed production.

On a machine authorised to access **your own database**, export using native PostgreSQL tools. Use matching/newer PostgreSQL clients, private environment variables or `.pgpass` with restrictive permissions; never echo credentials. Schedule backups with your hosting/database provider, not an in-app dump job.

```sh
# One-time portable logical backup; keep output outside the repository.
pg_dump --dbname="$DATABASE_URL" --format=custom --no-owner --no-acl \
  --file=/SECURE-EXTERNAL-BACKUP-LOCATION/dgt.dump

# Restore into a NEW, EMPTY destination database; do not combine this with the baseline migration.
pg_restore --dbname="$DESTINATION_DATABASE_URL" --no-owner --no-acl \
  --exit-on-error /SECURE-EXTERNAL-BACKUP-LOCATION/dgt.dump
```

The dump restores the schema and rows, including memberships, opt-out hashes and audit history. **Never use `--clean` against a populated destination without a separate reviewed destructive-change plan.** Encrypt backups, restrict access, store separately from the host, rotate them according to your retention policy, and regularly test restoration. Managed Replit database recovery uses its own checkpoint/production recovery facilities; the app does not create dump jobs or backup tables.

The signed-in **Export JSON** download contains a tenant's profile, targets, leads, drafts, privacy settings, audit records, suppression history and suppression hashes. **Export CSV** contains leads and provenance. These are records exports, not a complete multi-tenant database backup or an identity-provider backup. Protect suppression hashes too; preserve them when migrating to prevent recontact. A portable JSON export is currently a documented format, not an automatic JSON restore endpoint.

## Leaving Replit: ordered checklist

1. Authorise and sync the latest source to the owner's private repository, including SQL migrations and this README. Inventory third-party licences.
2. Set up destination PostgreSQL, Node hosting, HTTPS and owner-controlled secrets. Test with synthetic data only.
3. Agree an identity-provider transfer/reset plan. Preserve membership mapping; export or migrate provider configuration separately.
4. Make an authorised database export. Test restore to an empty destination and validate workspace separation, record counts, opt-outs, audit history and login.
5. Arrange a short write freeze, take the final authorised export and restore, then compare counts again. Do not import live customer data into this development project.
6. Change the **owner-controlled** domain's A/AAAA/CNAME records to the new host, update auth callback/allowed origins and `APP_ORIGIN`, and obtain HTTPS certificates. DNS registrars and hosting are separate: transferring nameservers is not required just to change a website destination. Lower TTL in advance, keep the old host during propagation, and document a reversible DNS cutover. Remove stale AAAA records if the new host does not support IPv6.
7. Recheck login, tenant isolation, imports and exports at the custom domain. Email DNS (MX/SPF/DKIM/DMARC) should remain unchanged unless a separately authorised email migration requires it. Rotate old secrets only after the migration is verified.
8. Follow the agreed retention/deletion plan for the former host and backups. Keep evidence of deletion and owner access. No live sending is enabled by this migration.

## Free multi-source company discovery

The lead search uses an owner-fed shared public-data catalog. The catalog is separate from customer workspaces; selecting a result copies only that company and its citations into the signed-in workspace's review queue. Source searches use confirmed target industries/regions. A customer cannot supply a workspace ID or access another customer's private leads. No paid lead provider, shared Overpass server, website crawler, email sender, or invented contact record is included.

Supported public sources:

| Source | What it can provide | Limits and attribution |
| --- | --- | --- |
| OpenStreetMap regional extracts | Business names, map categories, locations, and only public general-inbox/website tags present in the extract | Owner downloads a regional `.osm.pbf` extract and loads it directly with `source:import` (a normalized CSV also works). Data is under ODbL 1.0; attribute OpenStreetMap contributors and review share-alike obligations. Coverage varies by area. |
| Companies House Free Company Data Product | Live UK company names, registration numbers, SIC descriptions and registered-office location | Monthly snapshot; no general business email and no proof of prospect fit. Preserve source links and follow its current Open Government Licence terms. |
| USAspending.gov award records | US federal award recipients with award references, recipient locations and available NAICS descriptions | Recipients of federal awards only, not a complete business directory. Award descriptions and records are not independently verified. |
| US Census County Business Patterns | US establishment, employment and payroll aggregates by industry/geography | Market context only; these figures never become company leads. Display the reference year and Census citation. |

Free datasets still require storage, database, compute and update time. Their being free does not mean hosting or maintenance is free. The app does not fetch a source file from a third party at runtime. The owner downloads licensed public snapshots and imports them to the configured PostgreSQL database; no customer search terms are sent to those source websites.

### Import or refresh a source snapshot

1. Back up the destination database and confirm the app's current `DATABASE_URL` points to the intended development or owner-managed database. Do not run a development import against production by accident.
2. Download each dataset directly from its official page. Keep source files outside the repository, for example under `$HOME/dgt-source-files/`; do not commit PBF, ZIP, CSV or database files.
3. Apply migrations `001_initial.sql`, `002_shared_rate_limits.sql`, and `003_public_source_catalog.sql` in order on a new owner-managed database. For the existing Replit development database, use the database schema workflow described in the PostgreSQL section above. The app does not run migrations at startup.
4. Run the streaming importer from the project root. For example:

```sh
pnpm --filter @workspace/api-server run source:import -- \
  --source=companies_house \
  --file="$HOME/dgt-source-files/BasicCompanyData.csv" \
  --version=2026-11

pnpm --filter @workspace/api-server run source:import -- \
  --source=usaspending \
  --file="$HOME/dgt-source-files/usaspending-awards.csv" \
  --version=fy2026-q4

pnpm --filter @workspace/api-server run source:import -- \
  --source=census_cbp \
  --file="$HOME/dgt-source-files/cbp.csv" \
  --version=2023

pnpm --filter @workspace/api-server run source:import -- \
  --source=osm \
  --file="$HOME/dgt-source-files/osm-businesses.csv" \
  --version=gb-2026-11 \
  --country=GB
```

Companies House expects its official header row and company status, company number, name, registered-address and SIC columns. USASpending expects an official award CSV containing award ID, recipient name, recipient location and available UEI/NAICS columns. It keeps company/organization recipients only (rejecting person-only recipient types and requiring an organizational name or type where the source supplies no type); this may omit some sole traders. Award descriptions are not copied into lead records. Census expects an official County Business Patterns CSV with a reference year, state/county, NAICS code/label and `ESTAB`/`EMP` values. The importer accepts the official field-name variants in these files and streams rows in batches.

The OSM importer accepts a **normalized CSV generated from an owner-controlled regional extract**; this project does not download PBF files or run a shared Overpass service. Include `id`/`@id`/`osm_id`, `name`, one or more of `shop`, `amenity`, `office`, `craft`, `tourism`, `addr:city`, `addr:state`/`addr:county`, `addr:postcode`, optional `website`/`contact:website`, `email`/`contact:email`, `lat`, `lon` and `timestamp` columns. Supply `--country=GB` or `--country=US`. The importer retains only general business inboxes from OSM; named-person and free-mail addresses are discarded.

The version is the source snapshot identifier. A currently published version cannot be overwritten: use a new identifier for a refresh. Failed imports keep the previous published snapshot available. Re-running a failed/incomplete version is idempotent when the same source file is used. Imports are serialized per source, use batches of 500 rows, and have default row caps of 2 million (OSM), 7 million (Companies House), 10 million (USASpending) and 1 million (Census). Set `--max-rows=N` to use a lower limit; the hard ceiling is 10 million. Exceeding the limit fails the new snapshot without replacing the active one. Publishing switches the active snapshot only after the whole file is read; one previous successful version is retained for rollback, and older/failed snapshots are removed after the next successful refresh. The browser shows only active snapshots, accepted row counts, version and source citations. `--help` prints the importer field guidance.

`pg_dump` includes the searchable catalog and snapshot metadata. The downloaded source archives and normalized OSM CSVs remain outside the app and are not bundled in database backups; keep a separate owner-controlled copy if you need to reproduce a snapshot, or download the official dataset again later.

After importing, sign in, confirm targeting and open **Find leads → Free-source search**. Search results show source evidence, links, data version, license notice and a transparent relevance score; Census remains a separate aggregate panel. Use **Add to review** to copy a company into the private workspace. It starts unqualified with its legal basis unassessed. Workspace-level duplicate checks and suppression safeguards still apply.

Source imports are operator actions, not customer-facing refresh buttons. Recheck official source terms, attribution and update schedules each time. This is a technical workflow, not legal advice or a UK GDPR/PECR/CAN-SPAM compliance certification.

## Security, privacy and responsible outreach

These are safeguards and design considerations, **not UK GDPR/PECR or CAN-SPAM certification or legal advice**. The owner must obtain legal review and publish appropriate terms, privacy notice and processor arrangements before accepting real customers.

- Every private API request authenticates through Clerk. Every workspace query resolves its tenant from the verified authentication subject, not a client-supplied workspace ID. Writes are transactional with row locks and role checks. No demo identity or development auth bypass exists.
- Membership records separate provider identity from business data. One-time random join codes are stored as SHA-256 hashes; no invitation email service is configured. Owners cannot remove themselves through member revocation.
- JSON validation/size limits, general-inbox restrictions, HTTP(S)-only source URLs, CSV formula escaping, same-origin write checks (CSRF protection for cookie-authenticated requests), request throttling, security headers and metadata-only request logs are enabled. The server never crawls supplied URLs.
- Request limits are shared through PostgreSQL in production and remain process-local in development. Production startup fails if shared limiting is not selected or its database table is unavailable. Trust only explicit reverse-proxy IPs/CIDRs, and keep the application port inaccessible except through those proxies.
- Suppression applies to imports, qualification and campaign eligibility, and cannot be reversed in the UI. Deleting a lead does not delete its minimal opt-out hash. Email/reason display is redacted after retention while hashes persist. Entire workspace deletion explicitly removes all records, including suppression records. Recreating a workspace starts a new empty dataset: preserve exports if the business must retain opt-out obligations.
- Retention is applied on every workspace access. Old lead records, campaign drafts and audit entries expire using original creation time; editing does not indefinitely extend their life. Inactive workspaces are not purged on a schedule in this prototype: operators must add a monitored tenant-scoped scheduled retention service before contractual deletion SLAs. This is not a backup-retention manager.
- Deleting a workspace is irreversible and requires typed confirmation. It does not delete the Clerk account or provider logs; handle identity deletion and data-subject requests with the provider separately. Audit entries contain IDs/counts, not email bodies or imported evidence.
- Before contacting anyone, determine whether they are a corporate subscriber, sole trader or partnership; assess applicable PECR consent rules and GDPR lawful basis, record consent/LIA evidence and transparency obligations, and respect source licence/terms. Public availability alone is not consent.
- CAN-SPAM requires accurate identity/subjects, appropriate advertising identification, valid physical address, clear functioning opt-out, and timely suppression. Draft previews include sender/privacy fields and an explicit opt-out integration warning. Opt-out management exists, **but there is no functioning outbound unsubscribe channel because sending does not exist**.
- A future sending phase requires separately approved credentials and scope, verified sender domains, signed expiring unsubscribe links (GET confirmation then idempotent POST), inbound unsubscribe/complaint/bounce processing, suppression recheck immediately before dispatch, idempotent job keys, consent controls, provider rate limits and tenant-bound worker credentials.
- Future discovery connectors are contracts only, not scraping implementations. Honour directory licences, robots/terms, published API limits and privacy obligations. Use separately hosted discovery/outbound workers; never let a client choose its tenant ID.
- No file blobs are persisted. CSV text is parsed in memory, validated and discarded; only accepted structured records are stored. The `ObjectStore` contract allows conventional local/object storage later. Do not retain raw uploads without a deletion policy.

## Repository guide

- `artifacts/dgt-lead-engine`: customer React web app and branded auth pages.
- `artifacts/api-server/src/domain`: portable analysis, lead processing, tenancy and retention.
- `artifacts/api-server/src/routes`: authenticated API.
- `artifacts/api-server/src/connectors`: future worker/storage interfaces; outbound gate always refuses sending.
- `lib/db/src/schema`: PostgreSQL/Drizzle schema.
- `lib/api-spec/openapi.yaml`: API contract; regenerate clients with `pnpm --filter @workspace/api-spec codegen`.
- `migrations`: generic-host SQL migration history.
- `requests`: saved product requirements, so the owner's instructions remain in the repository.
- `.env.example`, `Dockerfile`: credential-free configuration/hosting templates.

The prototype is a foundation, not a claim of completed commercial hardening. Before real customer launch: independently review authentication/authorisation and legal policies, exercise the actual sign-up flow on the intended domain, test recovery and deletion, configure monitoring and distributed limits as needed, and complete the identity-provider ownership transfer plan. Live discovery, sending, real billing, automatic JSON restore and automated inactive-tenant retention are intentionally not implemented.
