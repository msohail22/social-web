import { notBlocked, notMuted } from "./social";

/** Feed score uses trigger-maintained counters, so ranking does not run per-post COUNT queries. */
const SCORE = "unixepoch(p.created_at) + 3600 * min(12, p.like_count + p.comment_count)";

export const RANKING_VERSION = 2;
const MAX_FEED_POSTS = 500;
const DEFAULT_TTL_SECONDS = 600;

export class FeedSnapshotExpiredError extends Error {
  constructor() {
    super("This feed page expired. Refresh the feed to continue.");
    this.name = "FeedSnapshotExpiredError";
  }
}

const rankFeed = async (db: D1Database, viewerId: string): Promise<string[]> => {
  const { results } = await db.prepare(
    `SELECT p.id FROM posts p
     WHERE p.hidden = 0
       AND EXISTS (SELECT 1 FROM auth_users profile WHERE profile.id = p.author_id AND profile.profile_hidden = 0)
       AND (p.author_id = ? OR EXISTS (SELECT 1 FROM feed_inbox fi WHERE fi.user_id = ? AND fi.post_id = p.id))
       AND ${notBlocked("p.author_id")} AND ${notMuted("p.author_id")}
     ORDER BY ${SCORE} DESC, p.id DESC LIMIT ${MAX_FEED_POSTS}`,
  ).bind(viewerId, viewerId, viewerId, viewerId, viewerId).all<{ id: string }>();
  return results.map((row) => row.id);
};

/** KV snapshots keep cursor pages stable if likes, comments or follows change while scrolling. */
export const feedPage = async (
  env: { DB: D1Database; FEED_CACHE: KVNamespace; FEED_TTL_SECONDS?: string },
  viewerId: string,
  cursor: string | undefined,
  size: number,
): Promise<{ ids: string[]; nextCursor: string | null }> => {
  let [snapshot, offsetText] = cursor?.split(":") ?? [];
  const offset = Math.max(0, Math.trunc(Number(offsetText)) || 0);
  const key = (id: string) => "feed:v" + RANKING_VERSION + ":" + viewerId + ":" + id;

  let ids: string[] | null = null;
  let snapshotStored = Boolean(snapshot);

  if (snapshot) {
    try {
      ids = await env.FEED_CACHE.get<string[]>(key(snapshot), "json");
    } catch {
      throw new FeedSnapshotExpiredError();
    }
    if (!ids) throw new FeedSnapshotExpiredError();
  } else {
    ids = await rankFeed(env.DB, viewerId);
    snapshot = crypto.randomUUID();
    snapshotStored = ids.length <= size;
    if (ids.length > size) {
      const ttl = Math.max(60, Math.min(3600, Number(env.FEED_TTL_SECONDS) || DEFAULT_TTL_SECONDS));
      try {
        await env.FEED_CACHE.put(key(snapshot), JSON.stringify(ids), { expirationTtl: ttl });
        snapshotStored = true;
      } catch (error) {
        snapshotStored = false;
        console.warn(JSON.stringify({
          level: "warn",
          event: "cache.feed_snapshot_write_failed",
          message: error instanceof Error ? error.message : "Unknown error",
        }));
      }
    }
  }

  const page = ids.slice(offset, offset + size);
  const end = offset + size;
  return {
    ids: page,
    nextCursor: snapshotStored && end < ids.length ? snapshot + ":" + end : null,
  };
};
