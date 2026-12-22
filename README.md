# Social Web

A social networking application built with React, TypeScript, Hono and Cloudflare Workers. The current implementation includes authentication, profiles, follows, posts, ranked feeds, interactions, bookmarks, moderation, direct messages, media attachments, search, notifications, analytics and realtime post updates.

## Architecture

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the system design and data flows.

- **Web:** React 19, TypeScript, Vite, React Router, Tailwind CSS and TanStack Query.
- **API:** Hono on Cloudflare Workers.
- **Primary database:** Cloudflare D1.
- **Feed snapshots and cache:** Cloudflare KV.
- **Media:** Cloudflare R2.
- **Async jobs:** Cloudflare Queues for notification delivery, activity logging and feed fan-out.
- **Telemetry:** Workers Analytics Engine for per-request status and latency dimensions.
- **Realtime:** SQLite-backed Durable Objects with hibernatable WebSockets for post interactions.

## Requirements

- Bun (current stable release)
- Git
- Cloudflare account only for remote provisioning and deployment

## Run locally

Install API dependencies and apply local D1 migrations:

```powershell
cd apps/api
bun install
bun run db:migrate
bun run dev
```

In a second terminal, start the web application:

```powershell
cd apps/web
bun install
bun run dev
```

Open the local Vite URL shown by the web command (normally http://localhost:5173).

The API Worker runs separately through Wrangler. The web Worker/Vite development configuration forwards `/api/*` requests to the API service binding.

## Quality checks

Run these commands from their respective app folders:

**API**

```powershell
cd apps/api
bun run typecheck
bun test
```

**Web**

```powershell
cd apps/web
bun run lint
bun run build
```

**API load smoke test**

Start the API locally, then in another API terminal:

```powershell
$env:SOCIAL_WEB_API_URL="http://127.0.0.1:8787"
$env:LOAD_REQUESTS="200"
$env:LOAD_CONCURRENCY="10"
bun run load:smoke
```

This exercises the public health endpoint only. It is a latency smoke test, not a production capacity benchmark.

## Database migrations

Local:

```powershell
cd apps/api
bun run db:migrate
```

Remote:

```powershell
cd apps/api
bun run db:migrate:remote
```

The migration history includes the core social schema, sessions, safety tools, media, direct messages, denormalized counters, feed inbox, activity events, search documents and FTS5 search.

## Cloudflare provisioning

Create the required resources once:

```powershell
bunx wrangler d1 create social-web-api
bunx wrangler r2 bucket create social-web-media
bunx wrangler kv namespace create FEED_CACHE
bunx wrangler queues create social-web-jobs
bunx wrangler queues create social-web-jobs-dlq
```

Update `apps/api/wrangler.jsonc` with the real D1 database ID and KV namespace ID returned by Wrangler. The R2 bucket and Queue names must match the configuration.

The `PostRoom` Durable Object uses the declarative SQLite `exports` configuration. Wrangler provisions its namespace on the first deployment; no legacy migration tag should be added for it.

Set any required Worker variables in Cloudflare:
- `ALLOWED_ORIGINS`: comma-separated external origins allowed to call the API.
- `RATE_LIMITS`: optional per-minute overrides such as `post=20,like=100`.
- `BLOCKED_TERMS`: optional comma-separated words/phrases checked by the basic moderation hook.
- `FEED_TTL_SECONDS`: optional feed snapshot TTL (minimum 60 seconds).

## Deploy order

Deploy the API first, then the web Worker:

```powershell
cd apps/api
bun run db:migrate:remote
bun run deploy
```

```powershell
cd apps/web
bun run deploy
```

The remote deployment has not been performed from this development session. It requires the real resource IDs and access to the Cloudflare account.

## Operational notes

- Direct messages are persisted in D1 and the web client refreshes them by polling; they are not yet WebSocket-realtime.
- Post likes/comments publish realtime events through a per-post Durable Object room.
- Image thumbnails are generated in the browser and uploaded alongside originals. A server-side image processing queue is not configured yet.
- Queue jobs currently cover notification delivery, activity events and feed fan-out. Search index changes are maintained by D1 triggers.
- The hourly Cron handler removes abandoned uploads, expired sessions and old rate-limit windows.
- See [docs/OPERATIONS.md](docs/OPERATIONS.md) for testing, backup caveats, security checks and launch runbooks.
- See [docs/EXECUTION_STATUS.md](docs/EXECUTION_STATUS.md) for the latest implementation assessment against the roadmap.
