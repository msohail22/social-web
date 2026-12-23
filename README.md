# Social Web

A social networking application built with React, TypeScript, Hono and Cloudflare Workers. It includes authentication, profiles, follows, posts, ranked feeds, interactions, bookmarks, moderation, direct messages, media attachments, full-text search, notifications, analytics and realtime updates.

## Architecture

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for system design and data flows.

- **Web:** React 19, TypeScript, Vite, React Router, Tailwind CSS and TanStack Query.
- **API:** Hono on Cloudflare Workers.
- **Primary database:** Cloudflare D1.
- **Feed snapshots and profile cache:** Cloudflare KV.
- **Media originals and previews:** Cloudflare R2.
- **Media transformation:** Cloudflare Images binding, invoked by a retryable Queue job.
- **Async jobs:** Cloudflare Queues for notification delivery, activity logging, feed fan-out and thumbnail processing.
- **Telemetry:** Workers Analytics Engine for request status, latency and queue job outcomes.
- **Realtime:** SQLite-backed Durable Objects with hibernatable WebSockets for post interactions and direct messages.

## Requirements

- Bun (current stable release)
- Git
- Cloudflare account with Workers, D1, KV, R2, Queues and Images access for remote deployment

## Run locally

From the repository root, install both app dependencies and apply the local database migrations:

```powershell
bun run install:all
bun run db:migrate:local
```

Optional local API overrides can be created from `apps/api/.dev.vars.example` by copying it to `apps/api/.dev.vars` and editing the values. The example contains no secrets.

Start the API and web dev servers together:

```powershell
bun run dev
```

The API Worker runs through Wrangler and the web Worker/Vite development configuration forwards `/api/*` requests to the API service binding. `Ctrl+C` stops both servers. Separate terminals are also supported with `bun run dev:api` and `bun run dev:web`. Local environments without the Cloudflare Images binding accept image uploads but leave server-generated thumbnail status as `pending`; run the full media processing check after deploying to Cloudflare.

## Quality checks

Run all baseline checks from the repository root:

```powershell
bun run typecheck
bun run test
bun run lint
bun run build
```

API health smoke test (start the API first):

```powershell
$env:SOCIAL_WEB_API_URL="http://127.0.0.1:8787"
$env:LOAD_REQUESTS="200"
$env:LOAD_CONCURRENCY="10"
bun --cwd apps/api run load:smoke
```

This exercises the health endpoint only. It is not a production capacity benchmark.

Browser E2E, accessibility and local load smoke (uses isolated temporary D1 data and removes it after the run):

```powershell
cd apps/web
bun run e2e:install
bun run e2e
```

The suite covers registration, login/logout, post creation, follow/feed, search, WCAG 2.1 A/AA checks on registration and home, and a small authenticated API baseline (five post writes and ten concurrent feed reads, each p95 under two seconds on the local Worker). It is a regression smoke check, not sustained or production capacity testing.

## Database migrations

Local:

```powershell
cd apps/api
bun run db:migrate
```

Remote migrations are run by the deployment script after the first API deploy has provisioned D1:

```powershell
cd apps/api
bun run db:migrate:remote
```

The migration history covers authentication, core social tables, safety/moderation, R2 media, direct messages, denormalized counters, feed inbox, activity, search documents, FTS5, media thumbnail processing state and query-performance indexes.

## Deploy to Cloudflare

Authenticate once:

```powershell
bunx wrangler login
```

From the repository root, run:

```powershell
.\scripts\deploy-cloudflare.ps1
```

The script checks/creates `social-web-jobs` and `social-web-jobs-dlq`, deploys the API once so Wrangler can provision its D1/KV/R2/Durable Object bindings, applies remote D1 migrations, redeploys the API and then deploys the web Worker.

The Wrangler file intentionally omits account-specific D1/KV/R2 resource IDs. Wrangler's automatic provisioning creates and links those resources on first deploy. Queue resources are explicitly created by the script before the consumer Worker is deployed. The Images binding is enabled in the Worker configuration; it is not a separate bucket to create.

The first API deploy occurs before migrations so D1 can be provisioned. Do not attach a production custom domain or route traffic until the script completes successfully and the post-deploy checks pass.

## Runtime configuration

Configure Worker variables in the Cloudflare dashboard as needed:

- `ALLOWED_ORIGINS`: comma-separated external origins allowed to call the API.
- `RATE_LIMITS`: per-minute overrides such as `post=20,like=100`.
- `BLOCKED_TERMS`: comma-separated terms for the basic moderation hook.
- `FEED_TTL_SECONDS`: feed snapshot TTL (bounded by the application).
- `PROFILE_CACHE_TTL_SECONDS`: profile DTO cache TTL (60–300 seconds).

Workers Analytics Engine creates the configured dataset when the first request metric is written. The Images binding runs only after it is enabled for this Worker.

## Operations and backups

D1 logical backup:

```powershell
.\scripts\backup-d1.ps1
```

Restore the exported D1 rows into a newly provisioned empty database after migrations:

```powershell
.\scripts\restore-d1.ps1 -BackupPath .\backups\d1-YYYYMMDD-HHMMSS
```

The D1 scripts do not back up or restore R2 image objects, secrets, Analytics Engine data or Cloudflare account configuration. Do not consider a D1-only export a complete application backup. The FTS5 virtual table is rebuilt from `search_documents` through triggers during restore.

See [docs/OPERATIONS.md](docs/OPERATIONS.md) for backup caveats, deployment verification and runbooks, [docs/EXECUTION_STATUS.md](docs/EXECUTION_STATUS.md) for roadmap status, and [docs/LAUNCH_READINESS.md](docs/LAUNCH_READINESS.md) for remaining Sprint 11 release gates.

## Known boundaries

- Direct messages use Durable Object WebSockets and keep D1 polling as a fallback.
- Search documents and FTS5 are maintained synchronously by D1 triggers to keep the index atomic with source writes; a separate search Queue consumer is not used.
- Email and outbound webhook dispatch require a delivery provider/endpoint and credentials; no provider is configured in this repo.
- Distributed traces, active Cloudflare alert policies, formal SLO enforcement, human accessibility review and sustained production load tests still require external setup or verification.
