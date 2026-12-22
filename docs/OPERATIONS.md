# Operations and launch runbook

## Local development

1. Install Bun.
2. In `apps/api`, run `bun install`, `bun run db:migrate` and `bun run dev`.
3. In `apps/web`, run `bun install` and `bun run dev`.
4. Verify the health endpoint and sign up two test users.
5. Exercise create post, follow/unfollow, feed pagination, likes/comments, bookmarks, profile reporting, comment/post reporting, direct messages and notification preferences.

## Required Cloudflare resources

Before remote deployment, provision:
- D1 database named `social-web-api`.
- R2 bucket `social-web-media`.
- KV namespace bound as `FEED_CACHE`.
- Queue `social-web-jobs`.
- Dead-letter Queue `social-web-jobs-dlq`.
- Durable Object class `PostRoom` using SQLite storage (provisioned declaratively by Wrangler from the Worker exports configuration).

Replace the placeholder D1 database ID and KV namespace ID in `apps/api/wrangler.jsonc` with the actual values returned by Wrangler. Confirm the Worker has the correct production bindings before deployment.

## Deploy sequence

1. Apply remote D1 migrations.
2. Deploy the API Worker (including the Queue consumer, hourly Cron handler and Durable Object).
3. Confirm `/api/v1/health`.
4. Deploy the web Worker after its API service binding can resolve.
5. Test sign-up/sign-in, posting, media upload, one follow, one notification, one direct message and realtime post updates.

Do not run migrations against production until the target D1 database ID has been verified.

## Queue operations

The Queue consumer acknowledges successful jobs and requests retry on handler failures. Configure the dead-letter Queue in Wrangler and inspect it during incident triage. Jobs use stable identifiers or idempotent `INSERT OR IGNORE` operations to tolerate retries.

Current job families: notification delivery, activity events and feed fan-out. Email/webhook delivery and server-side media transformations are not configured.

## Scheduled cleanup

An hourly Cron handler:
- Deletes R2 originals and thumbnails for unattached media older than 24 hours.
- Removes matching unattached media metadata from D1.
- Removes expired session records.
- Removes old fixed-window rate-limit rows.

## Logging and initial SLO suggestions

The API emits one JSON request log per request with a request ID, route, status, latency and authenticated user ID. It also writes request dimensions and latency to Workers Analytics Engine when the configured dataset binding is active. It does not log cookies, authorization headers, bodies or query strings.

Suggested initial operational targets (to be validated with real traffic, not yet enforced as SLOs):
- API availability: 99.5% monthly.
- Auth/feed/post read p95 latency: under 500 ms.
- Write API p95 latency: under 750 ms, excluding media transfer.
- Queue age: under 60 seconds for normal notification/feed jobs.
- 5xx rate: under 1% over a rolling 15-minute window.

Workers Analytics Engine provides request telemetry when its binding is deployed. Distributed traces and alert policies are not provisioned by this repository yet.

## D1 backup and restore caveat

The database now contains an FTS5 virtual table. Cloudflare documents a special SQLite-CLI-compatible export mode for D1 databases containing virtual tables. Such an export is not directly importable back into D1. Keep an additional logical export of ordinary tables or a reproducible migration-and-data restore procedure, and rebuild the FTS5 index after restoring the source tables.

Do not treat a successful export command as proof that a full restore has been tested.

## Security review checklist

- Confirm production session cookies are Secure, HttpOnly and SameSite as intended.
- Confirm all production external origins are explicitly listed in `ALLOWED_ORIGINS`.
- Verify D1, R2, KV, Queue and Durable Object bindings belong to the intended environment.
- Test unauthenticated access to all protected API routes.
- Test block/mute visibility for posts, comments, profiles, media, messages and notifications.
- Test report/moderation actions with admin and non-admin accounts.
- Verify the real production rate limits against expected traffic.
- Verify no secrets, cookies, password hashes or session tokens appear in logs.
- Rotate Cloudflare credentials if they were ever committed or shared.

## Accessibility and manual E2E checklist

Run the manual flows in [TESTING.md](TESTING.md), including keyboard-only navigation, screen-reader labels, focus visibility, empty/error/loading states and narrow mobile viewport checks.
