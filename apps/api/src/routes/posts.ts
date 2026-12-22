import { Hono } from "hono";
import { requireAuth } from "../middleware";
import type { AppEnv } from "../types/bindings";
import { decodeCursor, encodeCursor, likePattern, PAGE_SIZE, readJson } from "./helpers";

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
};

// The first bound parameter is always the viewer's id.
const SELECT_POSTS = `
	SELECT p.id, p.content, p.tags, p.created_at, u.name, u.username,
		(SELECT COUNT(*) FROM post_likes l WHERE l.post_id = p.id) AS likes,
		(SELECT COUNT(*) FROM comments m WHERE m.post_id = p.id) AS comments,
		EXISTS (SELECT 1 FROM post_likes l WHERE l.post_id = p.id AND l.user_id = ?) AS liked
	FROM posts p JOIN auth_users u ON u.id = p.author_id
`;

const toPost = (row: PostRow) => ({
	id: row.id,
	content: row.content,
	tags: JSON.parse(row.tags) as string[],
	createdAt: row.created_at,
	author: { name: row.name, username: row.username },
	likeCount: row.likes,
	commentCount: row.comments,
	likedByMe: Boolean(row.liked),
});

const findPost = async (db: D1Database, viewerId: string, postId: string) => {
	const row = await db.prepare(`${SELECT_POSTS} WHERE p.id = ?`).bind(viewerId, postId).first<PostRow>();
	return row ? toPost(row) : null;
};

const parseTags = (value: unknown): string[] => {
	if (!Array.isArray(value)) return [];

	const tags = value
		.map((tag) => String(tag).trim().replace(/^#/, "").toLowerCase())
		.filter((tag) => /^[a-z0-9_]{1,30}$/.test(tag));

	return [...new Set(tags)].slice(0, 5);
};

export const postRoutes = new Hono<AppEnv>();

postRoutes.use("*", requireAuth);

/** Newest first. scope=feed limits to the viewer and the people they follow. */
postRoutes.get("/", async (c) => {
	const viewerId = c.get("user")!.id;
	const where: string[] = [];
	const params: string[] = [viewerId];

	if (c.req.query("scope") === "feed") {
		where.push("(p.author_id = ? OR p.author_id IN (SELECT following_id FROM follows WHERE follower_id = ?))");
		params.push(viewerId, viewerId);
	}

	const author = c.req.query("author");
	if (author) {
		where.push("u.username = ?");
		params.push(author);
	}

	const query = c.req.query("q")?.trim();
	if (query) {
		where.push("(p.content LIKE ? ESCAPE '\\' OR p.tags LIKE ? ESCAPE '\\')");
		params.push(likePattern(query.replace(/^#/, "")), likePattern(query.replace(/^#/, "")));
	}

	const cursor = decodeCursor(c.req.query("cursor"));
	if (cursor) {
		where.push("(p.created_at, p.id) < (?, ?)");
		params.push(...cursor);
	}

	const { results } = await c.env.DB.prepare(
		`${SELECT_POSTS} ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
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

	if (!content) return c.json({ error: "Write something before posting." }, 400);
	if (content.length > MAX_POST_LENGTH) {
		return c.json({ error: `Posts are limited to ${MAX_POST_LENGTH} characters.` }, 400);
	}

	const viewerId = c.get("user")!.id;
	const id = crypto.randomUUID();

	await c.env.DB.prepare("INSERT INTO posts (id, author_id, content, tags, created_at) VALUES (?, ?, ?, ?, ?)")
		.bind(id, viewerId, content, JSON.stringify(parseTags(body.tags)), new Date().toISOString())
		.run();

	return c.json({ post: await findPost(c.env.DB, viewerId, id) }, 201);
});

postRoutes.get("/:postId", async (c) => {
	const post = await findPost(c.env.DB, c.get("user")!.id, c.req.param("postId"));
	return post ? c.json({ post }) : c.json({ error: "Post not found." }, 404);
});

postRoutes.on(["PUT", "DELETE"], "/:postId/like", async (c) => {
	const viewerId = c.get("user")!.id;
	const postId = c.req.param("postId");

	if (!(await findPost(c.env.DB, viewerId, postId))) return c.json({ error: "Post not found." }, 404);

	const sql =
		c.req.method === "PUT"
			? "INSERT OR IGNORE INTO post_likes (post_id, user_id) VALUES (?, ?)"
			: "DELETE FROM post_likes WHERE post_id = ? AND user_id = ?";
	await c.env.DB.prepare(sql).bind(postId, viewerId).run();

	return c.json({ post: await findPost(c.env.DB, viewerId, postId) });
});

postRoutes.get("/:postId/comments", async (c) => {
	const { results } = await c.env.DB.prepare(
		`SELECT m.id, m.content, m.created_at, u.name, u.username
		 FROM comments m JOIN auth_users u ON u.id = m.author_id
		 WHERE m.post_id = ? ORDER BY m.created_at, m.id LIMIT 200`,
	)
		.bind(c.req.param("postId"))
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
	if (!(await findPost(c.env.DB, viewer.id, postId))) return c.json({ error: "Post not found." }, 404);

	const comment = {
		id: crypto.randomUUID(),
		content,
		createdAt: new Date().toISOString(),
		author: { name: viewer.name, username: viewer.username },
	};

	await c.env.DB.prepare("INSERT INTO comments (id, post_id, author_id, content, created_at) VALUES (?, ?, ?, ?, ?)")
		.bind(comment.id, postId, viewer.id, content, comment.createdAt)
		.run();

	return c.json({ comment }, 201);
});
