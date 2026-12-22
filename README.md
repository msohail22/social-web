# social-web

A social network on Cloudflare: a React app (`apps/web`) and a Hono API with a D1 database (`apps/api`).

## Run locally

Start the API, then the web app in a second terminal:

```bash
cd apps/api
bun install
bun run db:migrate
bun run dev
```

```bash
cd apps/web
bun install
bun run dev
```

Open http://localhost:5173. The web worker forwards `/api/*` to the API worker through a service binding, so no environment variables are needed.

## Moderators and limits

Make someone a moderator, from `apps/api`:

```bash
bunx wrangler d1 execute social-web-api --local --command "UPDATE auth_users SET is_admin = 1 WHERE email = 'you@example.com'"
```

Optional API variables: `RATE_LIMITS` (per minute, for example `post=20,like=100`) and `BLOCKED_TERMS` (comma-separated).

## Images and feed

Images are stored in R2, small feed thumbnails are uploaded separately, and ranked feed snapshots are stored in KV. Unattached uploads are deleted after 24 hours by the hourly scheduled handler.

Before deploying, create the Cloudflare resources:

```bash
bunx wrangler r2 bucket create social-web-media
bunx wrangler kv namespace create FEED_CACHE
bunx wrangler queues create social-web-notifications
bunx wrangler queues create social-web-notifications-dlq
```

Put the real KV namespace id and D1 database id in `apps/api/wrangler.jsonc`. Notification events are sent through the Queue when the binding exists; local tests and environments without it use the same idempotent D1 delivery function synchronously.

Direct messages are stored in D1 and refresh by polling; they are not realtime yet.

## Checks

- API: `bun run typecheck` and `bun test`
- Web: `bun run lint` and `bun run build`

## Deploy

1. Create the database with `bunx wrangler d1 create social-web-api` and put its id in `apps/api/wrangler.jsonc`.
2. In `apps/api`, run `bunx wrangler d1 migrations apply social-web-api --remote`, then `bun run deploy`.
3. In `apps/web`, run `bun run deploy`.

Set `ALLOWED_ORIGINS` (comma-separated) on the API only if a site on another origin needs to call it.
