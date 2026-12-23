import { Hono } from "hono";
import { requireAuth } from "../middleware";
import { moderate } from "../services/moderation";
import { feedPage, FeedSnapshotExpiredError } from "../services/feed";
import { notBlocked, notMuted, notify } from "../services/social";
import { enqueueFeedFanout } from "../services/feed-fanout";
import { recordActivity } from "../services/activity";
import { publishPostEvent } from "../services/realtime";
import type { AppEnv } from "../types/bindings";
import { decodeCursor, encodeCursor, toFtsQuery, PAGE_SIZE, readJson, requestQueue } from "./helpers";

const MAX_POST_LENGTH = 500;
const MAX_COMMENT_LENGTH = 300;

type PostRow = {
	id: string;
	content: string;
	tags: string;
	created_at: string;
	name: string;
	username: string;
	likes: number;
	comments: number;
	liked: number;
	bookmarked: number;
	author_id: string;
	images: string;
};

// The first two bound parameters are always the viewer's id.
const SELECT_POSTS = `
	SELECT p.id, p.author_id, p.content, p.tags, p.created_at, u.name, u.username,
		p.like_count AS likes,
		p.comment_count AS comments,
		EXISTS (SELECT 1 FROM post_likes l WHERE l.post_id = p.id AND l.user_id = ?) AS liked,
		EXISTS (SELECT 1 FROM bookmarks k WHERE k.post_id = p.id AND k.user_id = ?) AS bookmarked,
		(SELECT json_group_array(id) FROM (SELECT id FROM media WHERE post_id = p.id ORDER BY position)) AS images
	FROM posts p JOIN auth_users u ON u.id = p.author_id
`;

const toPost = (row: PostRow) => ({
	id: row.id,
	content: row.content,
	imageIds: JSON.parse(row.images) as string[],
	tags: JSON.parse(row.tags) as string[],
	createdAt: row.created_at,
	author: { name: row.name, username: row.username },
	likeCount: row.likes,
	commentCount: row.comments,
	likedByMe: Boolean(row.liked),
	bookmarkedByMe: Boolean(row.bookmarked),
});

/** A post the viewer may see: not hidden by a moderator and no block in either direction. */
const findRow = (db: D1Database, viewerId: string, postId: string) =>
	db
		.prepare(`${SELECT_POSTS} WHERE p.id = ? AND p.hidden = 0 AND u.profile_hidden = 0 AND ${notBlocked("p.author_id")}`)
		.bind(viewerId, viewerId, postId, viewerId, viewerId)
		.first<PostRow>();

const findPost = async (db: D1Database, viewerId: string, postId: string) => {
	const row = await findRow(db, viewerId, postId);
	return row ? toPost(row) : null;
};

const flag = (db: D1Database, postId: string, reason: string) =>
	db
		.prepare("INSERT INTO reports (id, reporter_id, post_id, reason, created_at) VALUES (?, NULL, ?, ?, ?)")
		.bind(crypto.randomUUID(), postId, reason, new Date().toISOString())
		.run();

const parseTags = (value: unknown): string[] => {
	if (!Array.isArray(value)) return [];

	const tags = value
		.map((tag) => String(tag).trim().replace(/^#/, "").toLowerCase())
		.filter((tag) => /^[a-z0-9_]{1,30}$/.test(tag));

	return [...new Set(tags)].slice(0, 5);
};

export const postRoutes = new Hono<AppEnv>();

postRoutes.use("*", requireAuth);

/** scope=feed is ranked (see services/feed.ts). Everything else is newest first. */
postRoutes.get("/", async (c) => {
	const viewerId = c.get("user")!.id;
	const where: string[] = ["p.hidden = 0", "u.profile_hidden = 0", notBlocked("p.author_id")];
	const params: string[] = [viewerId, viewerId, viewerId, viewerId];

	// Muted people still show on their own profile.
	if (!c.req.query("author")) {
		where.push(notMuted("p.author_id"));
		params.push(viewerId);
	}

	if (c.req.query("scope") === "bookmarks") {
		where.push("p.id IN (SELECT post_id FROM bookmarks WHERE user_id = ?)");
		params.push(viewerId);
	}

	if (c.req.query("scope") === "feed") {
		try {
			const { ids, nextCursor } = await feedPage(c.env, viewerId, c.req.query("cursor"), PAGE_SIZE);
			// Visibility is checked again here, in case something changed since the order was saved.
			const rows = await Promise.all(ids.map((id) => findRow(c.env.DB, viewerId, id)));
			return c.json({ posts: rows.filter((row) => row !== null).map(toPost), nextCursor });
		} catch (error) {
			if (error instanceof FeedSnapshotExpiredError) return c.json({ error: error.message, restart: true }, 410);
			throw error;
		}
	}

	const author = c.req.query("author");
	if (author) {
		where.push("u.username = ?");
		params.push(author);
	}

	const query = c.req.query("q")?.trim();
	if (query) {
		const fts = toFtsQuery(query.replace(/^#/, ""));
		if (fts) {
			where.push("EXISTS (SELECT 1 FROM search_documents_fts WHERE search_documents_fts MATCH ? AND target_type = 'post' AND target_id = p.id)");
			params.push(fts);
		} else {
			where.push("0 = 1");
		}
	}

	const cursor = decodeCursor(c.req.query("cursor"));
	if (cursor) {
		where.push("(p.created_at, p.id) < (?, ?)");
		params.push(...cursor);
	}

	const { results } = await c.env.DB.prepare(
		`${SELECT_POSTS} WHERE ${where.join(" AND ")}
		 ORDER BY p.created_at DESC, p.id DESC LIMIT ${PAGE_SIZE + 1}`,
	)
		.bind(...params)
		.all<PostRow>();

	const page = results.slice(0, PAGE_SIZE);
	const last = page.at(-1);

	return c.json({
		posts: page.map(toPost),
		nextCursor: results.length > PAGE_SIZE && last ? encodeCursor(last.created_at, last.id) : null,
	});
});

postRoutes.post("/", async (c) => {
	const body = await readJson(c);
	const content = typeof body.content === "string" ? body.content.trim() : "";

	const imageIds = Array.isArray(body.imageIds) ? [...new Set(body.imageIds.map(String))] : [];
	if (!content && !imageIds.length) return c.json({ error: "Write something or add an image." }, 400);
	if (imageIds.length > 4) return c.json({ error: "Add up to 4 images." }, 400);
	if (content.length > MAX_POST_LENGTH) {
		return c.json({ error: `Posts are limited to ${MAX_POST_LENGTH} characters.` }, 400);
	}

	const viewerId = c.get("user")!.id;
	const id = crypto.randomUUID();

	const verdict = moderate(content, c.env.BLOCKED_TERMS);
	if (verdict.action === "reject") return c.json({ error: verdict.reason }, 422);

	for (const imageId of imageIds) {
		const owned = await c.env.DB.prepare("SELECT 1 FROM media WHERE id = ? AND user_id = ? AND post_id IS NULL")
			.bind(imageId, viewerId)
			.first();
		if (!owned) return c.json({ error: "One of the images is not available. Add it again." }, 400);
	}

	const repeat = content && !imageIds.length && await c.env.DB.prepare("SELECT 1 FROM posts WHERE author_id = ? AND content = ? AND created_at > ?")
		.bind(viewerId, content, new Date(Date.now() - 10 * 60_000).toISOString())
		.first();
	if (repeat) return c.json({ error: "You already posted that a few minutes ago." }, 409);

	const createdAt = new Date().toISOString();
	await c.env.DB.prepare("INSERT INTO posts (id, author_id, content, tags, created_at) VALUES (?, ?, ?, ?, ?)")
		.bind(id, viewerId, content, JSON.stringify(parseTags(body.tags)), createdAt)
		.run();

	for (const [position, imageId] of imageIds.entries()) {
		await c.env.DB.prepare("UPDATE media SET post_id = ?, position = ? WHERE id = ?").bind(id, position, imageId).run();
	}
	if (verdict.action === "flag") await flag(c.env.DB, id, verdict.reason);
	const queue = requestQueue(c);
	await enqueueFeedFanout(c.env.DB, queue, { postId: id, authorId: viewerId, createdAt });
	await recordActivity(c.env.DB, queue, viewerId, "post.created", id);

	return c.json({ post: await findPost(c.env.DB, viewerId, id) }, 201);
});

postRoutes.get("/:postId", async (c) => {
	const post = await findPost(c.env.DB, c.get("user")!.id, c.req.param("postId"));
	return post ? c.json({ post }) : c.json({ error: "Post not found." }, 404);
});

postRoutes.on(["PUT", "DELETE"], "/:postId/like", async (c) => {
	const viewerId = c.get("user")!.id;
	const postId = c.req.param("postId");

	const row = await findRow(c.env.DB, viewerId, postId);
	if (!row) return c.json({ error: "Post not found." }, 404);

	const sql =
		c.req.method === "PUT"
			? "INSERT OR IGNORE INTO post_likes (post_id, user_id, created_at) VALUES (?, ?, ?)"
			: "DELETE FROM post_likes WHERE post_id = ? AND user_id = ?";
	if (c.req.method === "PUT") {
		await c.env.DB.prepare(sql).bind(postId, viewerId, new Date().toISOString()).run();
		const queue = requestQueue(c);
		await notify(c.env.DB, "like", viewerId, row.author_id, postId, queue);
		await recordActivity(c.env.DB, queue, viewerId, "post.liked", postId);
	} else {
		await c.env.DB.prepare(sql).bind(postId, viewerId).run();
	}
	const updated = await findPost(c.env.DB, viewerId, postId);
	if (updated) await publishPostEvent(c.env, { type: c.req.method === "PUT" ? "post.liked" : "post.unliked", postId, occurredAt: new Date().toISOString(), data: { likeCount: updated.likeCount } });
	return c.json({ post: updated });
});

postRoutes.on(["PUT", "DELETE"], "/:postId/bookmark", async (c) => {
	const viewerId = c.get("user")!.id;
	const postId = c.req.param("postId");
	if (!(await findRow(c.env.DB, viewerId, postId))) return c.json({ error: "Post not found." }, 404);

	if (c.req.method === "PUT") {
		await c.env.DB.prepare("INSERT OR IGNORE INTO bookmarks (user_id, post_id, created_at) VALUES (?, ?, ?)")
			.bind(viewerId, postId, new Date().toISOString())
			.run();
	} else {
		await c.env.DB.prepare("DELETE FROM bookmarks WHERE user_id = ? AND post_id = ?").bind(viewerId, postId).run();
	}
	return c.json({ post: await findPost(c.env.DB, viewerId, postId) });
});

postRoutes.post("/:postId/report", async (c) => {
	const viewerId = c.get("user")!.id;
	const postId = c.req.param("postId");
	const reason = String((await readJson(c)).reason ?? "").trim();
	if (!reason || reason.length > 200) return c.json({ error: "Give a reason of up to 200 characters." }, 400);
	if (!(await findRow(c.env.DB, viewerId, postId))) return c.json({ error: "Post not found." }, 404);

	await c.env.DB.prepare(
		"INSERT OR IGNORE INTO reports (id, reporter_id, post_id, reason, created_at) VALUES (?, ?, ?, ?, ?)",
	)
		.bind(crypto.randomUUID(), viewerId, postId, reason, new Date().toISOString())
		.run();
	return c.json({ ok: true });
});

postRoutes.get("/:postId/comments", async (c) => {
	const viewerId = c.get("user")!.id;
	if (!(await findRow(c.env.DB, viewerId, c.req.param("postId")))) return c.json({ error: "Post not found." }, 404);

	const { results } = await c.env.DB.prepare(
		`SELECT m.id, m.content, m.created_at, u.name, u.username
		 FROM comments m JOIN auth_users u ON u.id = m.author_id
		 WHERE m.post_id = ? AND m.hidden = 0 AND u.profile_hidden = 0 AND ${notBlocked("m.author_id")} AND ${notMuted("m.author_id")} ORDER BY m.created_at, m.id LIMIT 200`,
	)
		.bind(c.req.param("postId"), viewerId, viewerId, viewerId)
		.all<{ id: string; content: string; created_at: string; name: string; username: string }>();

	return c.json({
		comments: results.map((row) => ({
			id: row.id,
			content: row.content,
			createdAt: row.created_at,
			author: { name: row.name, username: row.username },
		})),
	});
});

postRoutes.post("/:postId/comments", async (c) => {
	const viewer = c.get("user")!;
	const postId = c.req.param("postId");
	const body = await readJson(c);
	const content = typeof body.content === "string" ? body.content.trim() : "";

	if (!content) return c.json({ error: "Write a comment first." }, 400);
	if (content.length > MAX_COMMENT_LENGTH) {
		return c.json({ error: `Comments are limited to ${MAX_COMMENT_LENGTH} characters.` }, 400);
	}
	const row = await findRow(c.env.DB, viewer.id, postId);
	if (!row) return c.json({ error: "Post not found." }, 404);

	const verdict = moderate(content, c.env.BLOCKED_TERMS);
	if (verdict.action === "reject") return c.json({ error: verdict.reason }, 422);

	const comment = {
		id: crypto.randomUUID(),
		content,
		createdAt: new Date().toISOString(),
		author: { name: viewer.name, username: viewer.username },
	};

	await c.env.DB.prepare("INSERT INTO comments (id, post_id, author_id, content, created_at) VALUES (?, ?, ?, ?, ?)")
		.bind(comment.id, postId, viewer.id, content, comment.createdAt)
		.run();

	const queue = requestQueue(c);
	await notify(c.env.DB, "comment", viewer.id, row.author_id, postId, queue);
	await recordActivity(c.env.DB, queue, viewer.id, "comment.created", comment.id);
	if (verdict.action === "flag") await flag(c.env.DB, postId, verdict.reason).catch(() => {});
	const updated = await findPost(c.env.DB, viewer.id, postId);
	if (updated) await publishPostEvent(c.env, { type: "comment.created", postId, occurredAt: new Date().toISOString(), data: { commentCount: updated.commentCount } });

	return c.json({ comment }, 201);
});
