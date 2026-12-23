# Testing checklist

## API automated checks

From `apps/api`:

```powershell
bun run typecheck
bun test
```

Tests use in-memory SQLite with all migrations and stubs for D1, R2, KV and Images. Coverage includes authentication/session revocation, cross-origin rejection, post validation/pagination, social graph, likes/comments, notifications/preferences, bookmarks, moderation, rate limits, media ownership/signature checks, ranked feed snapshots, FTS search/counter triggers, direct-message privacy/unread state, admin analytics, Queue idempotency and server-side media thumbnail processing (including GIF skip behavior) and migration-level query-performance index coverage.

## Web automated checks

From `apps/web`:

```powershell
bun run lint
bun run build
```

Browser, accessibility and local authenticated load checks (from `apps/web`):

```powershell
bun run e2e:install
bun run e2e
```

Playwright starts API and web servers on ports 8789 and 5183, uses a dedicated temporary D1 store, and deletes that store after the run. Tests cover registration, login/logout, post creation, follow/feed and search; axe-core checks WCAG 2.1 A/AA rules on registration and authenticated home, failing on serious or critical issues. The local load smoke sends five authenticated post writes and ten concurrent feed reads; each operation has a p95 threshold of two seconds. This is a quick regression threshold for the local Worker, not a capacity claim.

## Manual browser E2E scenarios

Use two regular accounts (Alice and Bob) and one moderator account.

1. Register Alice and Bob. Refresh both sessions and verify they remain signed in.
2. Alice follows Bob. Verify counts and follow state refresh.
3. Bob creates a text post. Alice sees it in her feed.
4. Alice likes and comments. Bob sees updated counts and a notification.
5. Keep post detail open in both browsers; verify likes/comments trigger realtime query refresh and reconnect after a temporary network interruption.
6. Bob uploads JPEG, PNG and WebP images. Verify originals and 480px WebP previews appear in the feed.
7. Upload an animated GIF and verify it remains animated without a static preview.
8. Search for a user, keyword and tag; use load-more for people and posts.
9. Save a post, open Bookmarks, then remove the bookmark.
10. Send a direct message. Verify inbox preview, unread count/read state and realtime delivery; verify polling is a fallback.
11. Block and mute the other account. Verify feed/profile/message visibility follows the selected action.
12. Report a post, comment and profile. Verify a moderator can hide or dismiss each target.
13. Change notification preferences and verify disabled notification types are not generated.
14. Open Analytics as a moderator and verify a non-admin receives 403.
15. Sign out and verify protected API routes return 401.

## Cloudflare runtime verification

After deployment:

- Create a test image and verify Queue consumer marks its media row `thumbnail_status='ready'` and a WebP preview is served with `?variant=thumbnail`.
- Verify a GIF row becomes `thumbnail_status='skipped'` and its original still plays.
- Force a test media processor error and verify retry/DLQ behavior and `thumbnail_error`.
- Verify Queue fan-out, notification delivery, Cron cleanup, DO post room and DO conversation room.
- Confirm Analytics Engine records request points.

## Accessibility review

- Navigate all core screens using only Tab, Shift+Tab, Enter, Space and Escape.
- Confirm visible focus on links, buttons, inputs and dialogs/prompts.
- Confirm every form input has a programmatic label and errors are announced.
- Check heading order and table header/row associations.
- Check contrast in the dark glass theme at desktop and mobile widths.
- Verify reduced-motion preferences are respected for non-essential animation.
- Test zoom at 200% without page-level horizontal scrolling.
- Check screen-reader announcements for loading, errors, message updates and realtime status.

## API load smoke

Set `SOCIAL_WEB_API_URL` and optionally `LOAD_REQUESTS` / `LOAD_CONCURRENCY`, then run `bun run load:smoke`. It tests the public health endpoint and reports status, error count, p50 and p95 latency. It is not a sustained load test and does not exercise D1 hot paths.

The Playwright load smoke above exercises authenticated D1-backed post/feed requests against an isolated local database.
