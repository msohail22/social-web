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

## Checks

- API: `bun run typecheck` and `bun test`
- Web: `bun run lint` and `bun run build`

## Deploy

1. Create the database with `bunx wrangler d1 create social-web-api` and put its id in `apps/api/wrangler.jsonc`.
2. In `apps/api`, run `bunx wrangler d1 migrations apply social-web-api --remote`, then `bun run deploy`.
3. In `apps/web`, run `bun run deploy`.

Set `ALLOWED_ORIGINS` (comma-separated) on the API only if a site on another origin needs to call it.
