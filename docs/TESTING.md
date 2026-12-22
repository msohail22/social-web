# Testing checklist

## API automated checks

From `apps/api`:

```bash
bun run typecheck
bun test
```

These tests use an in-memory SQLite database and the repository migrations. They also exercise the Queue consumer with idempotent notification, activity and feed-fan-out jobs. They cover authentication/session revocation, cross-origin write rejection, post validation and pagination, social graph behavior, likes/comments, notifications, bookmarks, moderation, rate limits, media ownership/validation, ranked feed snapshots, FTS search/counter triggers, direct messages and admin analytics.

## Web automated checks

From `apps/web`:

```bash
bun run lint
bun run build
```

## Manual browser E2E scenarios

Use two regular accounts (Alice and Bob) and one moderator account.

1. Register Alice and Bob. Refresh both sessions and verify they remain signed in.
2. Alice follows Bob. Verify counts and the follow state refresh.
3. Bob creates a text post. Alice sees it in her feed.
4. Alice likes and comments. Bob sees updated counts and a notification.
5. Verify a post detail screen receives a realtime event when a second browser likes/comments.
6. Bob uploads up to four images and publishes. Verify thumbnails appear in the feed and original images open.
7. Search for a user, keyword and tag; use load-more for people and posts.
8. Save a post, open Bookmarks, then remove the bookmark.
9. Send a direct message. Verify inbox preview, unread count and read state in the other account; keep both chat screens open and verify the message appears in realtime without waiting for the polling fallback.
10. Block and mute the other account. Verify feed/profile/message visibility follows the selected action.
11. Report a post, comment and profile. Verify a moderator can hide or dismiss each target.
12. Change notification preferences and verify disabled types are not generated.
13. Open Analytics as a moderator and verify a non-admin receives 403.
14. Sign out and verify protected API routes return 401.

## Accessibility review

- Navigate all core screens using only Tab, Shift+Tab, Enter, Space and Escape.
- Confirm visible focus on links, buttons, inputs and dialogs/prompts.
- Confirm every form input has a programmatic label and errors are announced.
- Check heading order and table header/row associations.
- Check contrast in the dark glass theme at desktop and mobile widths.
- Verify reduced-motion preferences are respected for non-essential animation.
- Test zoom at 200% without horizontal page-level scrolling.
- Check screen-reader announcements for loading, errors, message updates and realtime status.

## API load smoke

Set `SOCIAL_WEB_API_URL` and optionally `LOAD_REQUESTS` / `LOAD_CONCURRENCY`, then run:

```bash
bun run load:smoke
```

This checks the public health endpoint and reports status, error count, p50 and p95 latency. It is not a sustained load test, does not authenticate, and does not exercise D1 hot paths.
