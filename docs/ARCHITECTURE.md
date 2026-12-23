# Social Web architecture

## High-level topology

```mermaid
flowchart TB
  Browser[React web app]
  WebWorker[Web Cloudflare Worker]
  API[Hono API Worker]
  D1[(Cloudflare D1)]
  KV[(Cloudflare KV)]
  R2[(Cloudflare R2)]
  Images[Cloudflare Images binding]
  Queue[[Cloudflare Queue]]
  PostRoom[PostRoom Durable Object]

  Browser --> WebWorker
  WebWorker -->|/api/* service binding| API
  API --> D1
  API --> KV
  API --> R2
  API --> Queue
  Queue --> D1
  Queue --> Images
  Images --> R2
  API -->|post and conversation WebSockets| PostRoom
  PostRoom -->|broadcast| Browser
```

## Web application

- React 19 and TypeScript render the single-page application.
- React Router protects authenticated screens.
- TanStack Query owns API data, mutations, pagination and invalidation.
- The API client sends same-origin `/api/*` requests through the web Worker service binding.
- Search pages use cursor pagination for people and posts.
- The admin analytics screen is hidden from non-admin navigation; the API independently enforces admin authorization.

## API application

The Hono Worker applies middleware in this order:

1. CORS policy and cross-origin write rejection.
2. Cookie-session lookup and authenticated-user context.
3. Structured request logging with request ID, method, path, status and duration.
4. Per-category write rate limits.
5. Versioned API routes under `/api/v1`.

Sensitive request headers, cookies, bodies and query strings are not written to the structured request log.

## Data ownership

| Data | Store | Notes |
|---|---|---|
| Users and sessions | D1 | Password hashes and hashed session tokens |
| Follow graph | D1 | Unique follower/following pair and indexed counts |
| Posts, likes, comments | D1 | Denormalized counters maintained by triggers |
| Feed inbox | D1 | Fan-out entries; queue worker retries use idempotent inserts |
| Ranked feed snapshots | KV | Stable cursor snapshots with configurable TTL |
| Search documents | D1 | Source documents maintained by triggers |
| Full-text index | D1 FTS5 | Tokenized document index synchronized from search documents |
| Notifications | D1 | Queue-delivered and deduplicated by stable job ID |
| Conversations and messages | D1 | Two-member direct conversations and unread markers |
| Reports and moderation state | D1 | Post, comment and profile targets |
| Media metadata | D1 | Ownership, visibility, thumbnail state and failure information |
| Original images and thumbnails | R2 | Original uploads plus server-generated WebP previews |
| Media transformations | Cloudflare Images | Queue worker resizes raw R2 bytes to a bounded preview |
| Realtime rooms | Durable Objects | Hibernatable WebSocket rooms for posts and direct conversations |
| Activity events | D1 | Queue-consumed aggregate audit stream |

## Request flows

### Create a post

1. Authenticated request validates content, tags and any owned media IDs.
2. D1 writes the post; database triggers update post counts and search documents.
3. Media is attached to the post.
4. A feed-fan-out job is queued, or applied synchronously in local/test environments without a queue binding.
5. An activity event is queued or written synchronously.
6. The API returns the stable post DTO.

### Upload media

1. The API checks the JPEG/PNG/GIF/WebP signature, size and authenticated owner.
2. Original bytes are written to R2 and media metadata is inserted in D1.
3. Non-GIF images enqueue `media.process`; if no Queue is bound, the same processor runs inline.
4. The processor reads private R2 bytes, transforms to a 480px WebP preview through the Images binding and writes the preview to R2.
5. D1 stores the preview key and marks it `ready`. A failure stores a bounded error and the Queue retries; exhausted jobs go to the DLQ.
6. GIF uploads keep their original animation and use the original asset rather than a static preview.

### Follow a user

1. The API checks self-follow and block constraints.
2. D1 inserts the unique follow row.
3. Database triggers maintain follower/following counts.
4. Existing posts from the followed account are inserted into the follower's feed inbox.
5. A notification and activity event are queued, with a synchronous local fallback.

### Realtime interactions and messages

1. The authenticated API verifies access to the post or conversation.
2. The request is forwarded to a Durable Object named for the post or conversation ID.
3. The Durable Object accepts hibernatable WebSocket connections.
4. After a like/comment/message commits to D1, the API publishes a small event to the matching room.
5. Connected clients invalidate affected TanStack Query keys and refetch canonical data from D1.

Realtime events are hints to refresh server state; they are not a second source of truth. Direct-message polling remains as a fallback when WebSockets are unavailable.

### Search

Post and user writes maintain `search_documents` through D1 triggers. A second set of triggers updates the FTS5 virtual table. Search input is converted into quoted prefix tokens before it is sent to FTS5, rather than forwarding raw operators from the user.

### Background jobs

A single Queue carries discriminated jobs:

- `notification`: insert a notification if the recipient preference is enabled.
- `activity`: append an activity event.
- `feed.fanout`: insert feed inbox rows for the author's followers and the author.
- `media.process`: generate a WebP preview from private R2 bytes.

Handlers use stable identifiers or idempotent inserts/updates so a Queue retry does not duplicate target records. Search indexing stays synchronous in D1 triggers so it cannot lag behind the source row.

## Caching and consistency

- Ranked feed first pages are computed from the current feed inbox and cached as ordered ID snapshots in KV for stable cursor pagination.
- Subsequent cursor pages reuse the snapshot. A new first-page request gets a fresh ranking.
- Follow/unfollow updates the D1 feed inbox. Existing cursor snapshots remain stable until their TTL expires.
- D1 counters are updated by triggers and are the authoritative counts.
- Hot profile DTOs are cached per viewer and profile with a bounded TTL; every profile cache read rechecks profile visibility and incoming blocks against D1.
- Search documents and FTS5 stay in sync through triggers in the same D1 write path.

## Current architectural boundaries

- Email and outbound webhook jobs are not configured; they need a delivery provider, destination and secret.
- Search indexing is synchronous through D1 triggers rather than a separate search Queue consumer.
- Feed fan-out is queued, but the current feed ranking still applies visibility/block/mute filters at read time.
- The OpenFGA package remains a separate package; the main API's authorization decisions still use the D1 relationship tables and middleware.
