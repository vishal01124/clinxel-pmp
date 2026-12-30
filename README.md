# CLINXEL PMP — Clinical Research Management System
## PostgreSQL integration (TEST / STAGING ONLY)

This repository contains the existing PMP frontend and Express backend, now with
an asynchronous database adapter for both local SQLite demonstrations and the
dedicated CLINXEL Supabase PostgreSQL project.

**Target restriction:** only project reference `evtbgljzklntydjgwqtc` is accepted
for the PostgreSQL database. The server refuses other Supabase targets (including
DORMEDS). Tables live in the dedicated `clinxel_pmp` schema.

## Initialize Supabase without sharing credentials
1. Open the CLINXEL project's Supabase dashboard and choose Connect → Session
   pooler → URI. Replace the password placeholder with the actual database
   password; URL-encode reserved characters.
2. In this repository, Settings → Secrets and variables → Actions → New
   repository secret. Name it `CLINXEL_DATABASE_URL`; enter the complete URI as
   the private secret. Do not paste it into an issue, README, source file or chat.
3. Open Actions → CLINXEL Supabase Setup → Run workflow (branch `main`).
   Leave the synthetic seed option off to initialize the schema only.
   Enable it only for an empty staging database if a synthetic test operator is
   needed. It will refuse to seed a configured study.
4. The workflow builds, runs isolated PostgreSQL tests, initializes the
   private schema, then checks 28 tables and their RLS status. A green workflow
   means the database connection and schema check succeeded, not live frontend
   deployment or clinical-system validation.

The database password is a privileged migration credential. Restrict repository
write/workflow access and rotate it if previously exposed. Do not use this
credential in frontend code. For a production deployment provision a separate
least-privileged database role and use a protected server secret store.

## Run the existing app locally
Requires Node.js 24 and npm.
```sh
npm ci
cp .env.example .env
npm run dev
```
`PMP_MODE=local-demo` uses a local SQLite database with the original
demonstration dataset. The `.env` file is excluded from Git.

To test the isolated cloud database locally: set `PMP_MODE=cloud-staging` and
`CLINXEL_DATABASE_URL` in the local `.env`, then run:
```sh
npm run db:setup
# Optional, only when the database has no study configuration:
npm run db:seed:staging
npm run dev
```
Use the session-pooler URI exactly as issued by Supabase. TLS certificate
verification is enabled; if needed set `PMP_DB_CA_FILE` to a trusted project
certificate file, never disable TLS verification.

## Test and security scope
- `npm run build` builds the React frontend and TypeScript server.
- `npm run test:postgres` runs isolated PostgreSQL-compatible integration tests
  under PGlite (WASM), not the live Supabase project.
- Existing database writes and audit records execute transactionally.
- No patient database, WAL, local secrets or pre-existing patient records are
  imported. Only explicitly requested minimal synthetic staging configuration
  may be seeded.
- Tables are private, Data API client roles are denied, and RLS is enabled.
  The application currently uses a privileged database credential for staging;
  RLS is defense in depth, not authorization for an application owner role.
- The existing role selector is not real authentication. The server is
  restricted to loopback and both local and cloud modes are explicitly test-only.
  Do not route it through a public reverse proxy or enter real patient data.
  Before production: implement verified authentication and authorization for every
  record/site, separate privileged migration from restricted runtime access,
  encrypted transport, backups/restores, concurrency and security testing,
  validated signatures/audit, and documented clinical-system validation.
- GitHub Pages serves static files only; it cannot run this Express backend.
  A separately configured, secured backend host is needed for a live web app.

## Supabase Edge Functions hosted staging (synthetic test data only)

The existing Express routes also have a Supabase Edge entry, `server/edge.ts`.
GitHub Actions bundles the entry and deploys only the `clinxel-api` function to
project `evtbgljzklntydjgwqtc`. The runtime uses a dedicated non-owner PostgreSQL
login with role-specific policies, no delete permissions, and append-only audit
history. This does **not** implement clinical production authorization, validated
electronic signatures, MFA enforcement, or compliance validation.

Repository Actions secrets needed (never commit values or paste them into chat):
- `CLINXEL_DATABASE_URL`: existing approved migration database URL.
- `CLINXEL_SUPABASE_ACCESS_TOKEN`: short-lived/temporary Supabase account token
  authorized for this project; revoke it after successful deployment.
- `CLINXEL_STAGING_OPERATOR_ID`: UUID of a confirmed user created under the
  CLINXEL project's Authentication Users page. The function fails closed for
  clinical routes if the UUID is not configured. No public registration or
  demo user switching is allowed.

Run **CLINXEL Supabase Edge Backend** manually on main. The provisioning job
refuses a database with existing participant rows, and uses only the dedicated
clinical schema. It creates/rotates the restricted role and transfers its
random password as a private Edge secret; this initial-provision workflow is
not intended for redeployment after adding synthetic participants. The workflow
checks the live health endpoint and denial of unauthenticated API requests.
Then rerun **CLINXEL Pages Preview** to build the hosted staging login only if
the backend health endpoint is verified. The fallback remains a static preview.
