# Operations and launch runbook

## Local development

1. Install Bun.
2. From the repository root, run `bun run install:all`.
3. Run `bun run db:migrate:local` to initialize the local D1 database.
4. Optionally copy `apps/api/.dev.vars.example` to `apps/api/.dev.vars` and set local overrides.
5. Run `bun run dev` to start the API and web servers together. Press Ctrl+C to stop both.
6. Verify the health endpoint and sign up two test users.
7. Exercise create post, follow/unfollow, feed pagination, likes/comments, bookmarks, profile reporting, comment/post reporting, direct messages and notification preferences.

## First Cloudflare deployment

1. Install dependencies from the repo's instructions.
2. Run `bunx wrangler login` and confirm the correct Cloudflare account with `bunx wrangler whoami`.
3. From the repository root, run `.scriptsdeploy-cloudflare.ps1`.
4. The script creates the producer Queue and DLQ if they are missing.
5. The first API deployment allows Wrangler to provision the D1, KV, R2 and Durable Object resources declared in `apps/api/wrangler.jsonc`.
6. The script applies remote D1 migrations, redeploys the API and deploys the web Worker.

The first API deploy happens before D1 migrations because the D1 binding must exist before `d1 migrations apply` can target it. Do not attach a custom production domain or route normal traffic until the script completes and the post-deploy checks pass.

## Required Cloudflare resources and bindings

- D1 database `social-web-api`, binding `DB`.
- R2 bucket binding `MEDIA`.
- KV namespace binding `FEED_CACHE`.
- Cloudflare Images binding `IMAGES`.
- Queue `social-web-jobs`, producer binding `APP_QUEUE`.
- Dead-letter Queue `social-web-jobs-dlq`.
- Durable Object class `PostRoom`, binding `POST_ROOMS`, SQLite-backed storage.
- Analytics Engine dataset `social_web_api`, binding `ANALYTICS` (created when the first metric is written).

D1, KV and R2 IDs are intentionally omitted from the checked-in Wrangler file so Wrangler can create and link the resources on first deploy. Queue creation is handled explicitly by the deploy script because a consumer configuration requires an existing Queue.

## Post-deploy verification

After the script succeeds:

1. Open `/api/v1/health` on the web app domain and verify `{ "ok": true }`.
2. Create two normal accounts and verify sign-in persists after a page refresh.
3. Create a post with one JPEG/PNG/WebP attachment; verify the original uploads and a thumbnail becomes available.
4. Upload a GIF; verify the original remains animated and no static thumbnail is required.
5. Follow a user; verify notification, counts and feed inbox behavior.
6. Send a direct message with both chat pages open; verify realtime delivery and the polling fallback.
7. Like/comment on a post with two clients open; verify the post room updates.
8. Verify failed media jobs are retried and exhausted jobs appear in the DLQ.
9. Confirm the hourly Cron trigger runs and cleanup does not delete recently attached media.
10. Confirm Analytics Engine receives request points after real traffic.

Do not treat CI success as proof that these remote checks passed.

## Queue operations

The Queue consumer acknowledges successful jobs and retries handler failures. The `social-web-jobs` consumer retries failures up to five times, then sends them to `social-web-jobs-dlq`. Inspect the DLQ in the Cloudflare dashboard under Queues > `social-web-jobs-dlq` > Messages. Preview messages before acknowledging them; dashboard acknowledgement permanently removes a message.

Current job families: notification delivery, activity events, feed fan-out and media thumbnail processing. Search indexing remains atomic via D1 triggers. Email/webhook delivery is not configured; it requires a provider, endpoint and secret.

For a failed job, first use the logged job type and stable target ID (`postId`, `mediaId`, or notification/activity ID) to inspect the related D1 row and confirm whether the operation already completed. Fix the underlying code or binding issue, then create a replacement job with the same idempotency ID where the job type has one. Do not acknowledge a DLQ message until its effects are confirmed or a replacement is queued. Notification inserts and feed inbox writes are idempotent; external delivery is not available until a provider is configured. DLQ messages without an active consumer expire after Cloudflare's queue retention period, so review the queue during incidents.

Search indexing intentionally uses D1 triggers so source writes and the FTS5 index update atomically. Adding a second asynchronous search writer would create duplicate work and a stale-index window; revisit that design only if measured write latency justifies changing the consistency contract.

## Scheduled cleanup

An hourly Cron handler:
- Deletes R2 originals and thumbnails for unattached media older than 24 hours.
- Removes matching unattached media metadata from D1.
- Removes expired session records.
- Removes old fixed-window rate-limit rows.

## Feed and profile cache consistency

- A fresh feed request ranks current feed inbox rows. Multi-page results use a versioned KV snapshot for up to `FEED_TTL_SECONDS` (default 600 seconds) so likes/comments cannot reshuffle posts between pages.
- New posts and follow/unfollow/block changes update `feed_inbox`; existing page snapshots intentionally remain stable until their TTL expires. Starting a new feed request gets a new ranking snapshot.
- Profile summaries use viewer-scoped keys with a 60–300 second TTL. Profile edits and follow, block or mute changes delete the affected viewer/profile keys. Cache failures fall back to D1.
- Denormalized follower, following, post, like and visible comment counts are maintained by D1 triggers. After a restore or detected counter drift, run `bun run db:repair-counters` locally. For remote D1, take and verify a backup first, then run `bun run db:repair-counters:remote` against the intended account.
- The repair SQL recomputes counters from source rows. It is a manual maintenance operation and should not run concurrently with bulk imports or data repair.

## D1 backup and restore

Create a logical backup of ordinary D1 tables:

```powershell
.\scripts\backup-d1.ps1
```

Restore into a newly provisioned empty database only:

```powershell
.\scripts\restore-d1.ps1 -BackupPath .\backups\d1-YYYYMMDD-HHMMSS
```

The restore script applies this branch's migrations then imports rows in parent-first table order. Importing `search_documents` updates the FTS5 virtual table through its D1 triggers. The scripts do not back up/restore R2 objects, secrets, Analytics Engine data or account configuration. A D1-only restore will therefore not restore media bytes; export and verify R2 object backups separately before declaring disaster recovery complete.

The D1 FTS5 virtual table is excluded from the ordinary table exports. Cloudflare's CLI-only virtual-table dump option produces a SQLite-CLI-compatible dump that is not directly importable back into D1. Keep the source `search_documents` table and its triggers in the restore path.

A successful export is not proof of a successful restore. Run a restore rehearsal to a separate test database before production launch.

## Logging, metrics and initial SLO suggestions

The API emits one JSON request log per request with a request ID, route, status, latency and authenticated user ID. It writes request dimensions and latency to Workers Analytics Engine when the configured dataset binding is active. Cookies, authorization headers, bodies and query strings are not logged.

Queue jobs emit structured success/failure logs and Analytics Engine points keyed by queue and job type, with handler duration. Jobs produced by an HTTP request carry that request ID into queue logs and Analytics Engine indexes. This provides basic async correlation; it is not distributed tracing.

Suggested initial operational targets (to be validated with real traffic, not yet enforced as SLOs):
- API availability: 99.5% monthly.
- Auth/feed/post read p95 latency: under 500 ms.
- Write API p95 latency: under 750 ms, excluding media transfer.
- Queue age: under 60 seconds for normal jobs.
- 5xx rate: under 1% over a rolling 15-minute window.

Candidate thresholds, error budget and response actions are listed in [ALERTS.md](ALERTS.md). Cloudflare alert rules, destinations and SLO enforcement are account-specific and are not provisioned by this repository yet.

## Moderation and spam rules

The current safety checks are deliberately small and explainable:

- A post repeating the same text from the same author within 10 minutes returns `409`.
- More than three links in a post creates an automatic moderation report for moderator review.
- Configured `BLOCKED_TERMS` cause a post or comment to be rejected with `422`.
- Fixed-window rate limits count writes per authenticated user, or by IP for auth attempts. Defaults are `auth=10`, `post=10`, `comment=20`, `like=60`, `follow=30`, `report=10`, `media=20` and `message=30` per minute. Overrides use the `RATE_LIMITS` variable.

The API request log records the route and resulting status for rule decisions without logging the submitted text. A user can correct blocked content and retry, revise a duplicate post and retry, or wait for the `Retry-After` period on a `429`. Link-heavy posts remain available pending review; moderators can dismiss an automatic report or hide the content. If normal activity repeatedly hits a configured limit, tune that category after checking request logs and abuse patterns.

## Security review checklist

- Confirm production session cookies are Secure, HttpOnly and SameSite as intended.
- Confirm all production external origins are explicitly listed in `ALLOWED_ORIGINS`.
- Verify D1, R2, KV, Queue, Images and Durable Object bindings belong to the intended environment.
- Test unauthenticated access to all protected API routes.
- Test block/mute visibility for posts, comments, profiles, media, messages and notifications.
- Test report/moderation actions with admin and non-admin accounts.
- Verify the real production rate limits against expected traffic.
- Verify no secrets, cookies, password hashes or session tokens appear in logs.
- Rotate Cloudflare credentials if they were ever committed or shared.

## Accessibility and manual E2E

Run [TESTING.md](TESTING.md) before release, including keyboard-only navigation, screen-reader labels, focus visibility, responsive widths, empty/error/loading states and realtime reconnect checks.
