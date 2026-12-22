import { notBlocked, notMuted } from "./social";

/**
 * Feed score in seconds: publish time, plus one hour for each like or comment, up to twelve.
 * Ties are broken by id so the order is stable.
 */
const SCORE = `unixepoch(p.created_at) + 3600 * min(12,
	(SELECT COUNT(*) FROM post_likes l WHERE l.post_id = p.id) +
	(SELECT COUNT(*) FROM comments m WHERE m.post_id = p.id))`;

export const RANKING_VERSION = 1;
const MAX_FEED_POSTS = 500;
const DEFAULT_TTL_SECONDS = 600;

const rankFeed = async (db: D1Database, viewerId: string): Promise<string[]> => {
	const { results } = await db
		.prepare(
			`SELECT p.id FROM posts p
			 WHERE p.hidden = 0
				AND EXISTS (SELECT 1 FROM auth_users profile WHERE profile.id = p.author_id AND profile.profile_hidden = 0)
				AND (p.author_id = ? OR p.author_id IN (SELECT following_id FROM follows WHERE follower_id = ?))
				AND ${notBlocked("p.author_id")} AND ${notMuted("p.author_id")}
			 ORDER BY ${SCORE} DESC, p.id DESC LIMIT ${MAX_FEED_POSTS}`,
		)
		.bind(viewerId, viewerId, viewerId, viewerId, viewerId)
		.all<{ id: string }>();
	return results.map((row) => row.id);
};

/**
 * The first page is always ranked fresh and the order is saved in KV. Later pages read that
 * saved order, so new likes cannot make a post repeat or go missing while scrolling.
 */
export const feedPage = async (
	env: { DB: D1Database; FEED_CACHE: KVNamespace; FEED_TTL_SECONDS?: string },
	viewerId: string,
	cursor: string | undefined,
	size: number,
): Promise<{ ids: string[]; nextCursor: string | null }> => {
	let [snapshot, offsetText] = cursor?.split(":") ?? [];
	const offset = Math.max(0, Math.trunc(Number(offsetText)) || 0);
	const key = (id: string) => `feed:v${RANKING_VERSION}:${viewerId}:${id}`;

	let ids = snapshot ? await env.FEED_CACHE.get<string[]>(key(snapshot), "json") : null;
	if (!ids) {
		ids = await rankFeed(env.DB, viewerId);
		snapshot = crypto.randomUUID();
		if (ids.length > size) {
			// KV does not accept a TTL below 60 seconds.
			const ttl = Math.max(60, Number(env.FEED_TTL_SECONDS) || DEFAULT_TTL_SECONDS);
			await env.FEED_CACHE.put(key(snapshot), JSON.stringify(ids), { expirationTtl: ttl });
		}
	}

	const end = offset + size;
	return { ids: ids.slice(offset, end), nextCursor: end < ids.length ? `${snapshot}:${end}` : null };
};
