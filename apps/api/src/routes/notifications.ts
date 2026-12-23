import { Hono } from "hono";
import { requireAuth } from "../middleware";
import { notBlocked, notMuted } from "../services/social";
import type { AppEnv } from "../types/bindings";
import { readJson } from "./helpers";

export const notificationRoutes = new Hono<AppEnv>();

notificationRoutes.use("*", requireAuth);

notificationRoutes.get("/", async (c) => {
	const viewerId = c.get("user")!.id;
	const { results } = await c.env.DB.prepare(
		`SELECT n.id, n.type, n.post_id, n.created_at, n.read_at, u.name, u.username
		 FROM notifications n JOIN auth_users u ON u.id = n.actor_id
		 WHERE n.user_id = ? AND u.profile_hidden = 0 AND ${notBlocked("n.actor_id")} AND ${notMuted("n.actor_id")}
		 ORDER BY n.created_at DESC LIMIT 50`,
	)
		.bind(viewerId, viewerId, viewerId, viewerId)
		.all<{ id: string; type: string; post_id: string | null; created_at: string; read_at: string | null; name: string; username: string }>();

	return c.json({
		notifications: results.map((row) => ({
			id: row.id,
			type: row.type,
			postId: row.post_id,
			createdAt: row.created_at,
			read: row.read_at !== null,
			actor: { name: row.name, username: row.username },
		})),
	});
});

notificationRoutes.post("/read", async (c) => {
	await c.env.DB.prepare("UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL")
		.bind(new Date().toISOString(), c.get("user")!.id)
		.run();
	return c.json({ ok: true });
});

notificationRoutes.get("/preferences", async (c) => {
	const row = await c.env.DB.prepare("SELECT notify_likes, notify_comments, notify_follows FROM auth_users WHERE id = ?")
		.bind(c.get("user")!.id)
		.first<{ notify_likes: number; notify_comments: number; notify_follows: number }>();

	return c.json({
		likes: Boolean(row?.notify_likes),
		comments: Boolean(row?.notify_comments),
		follows: Boolean(row?.notify_follows),
	});
});

notificationRoutes.put("/preferences", async (c) => {
	const body = await readJson(c);
	const { likes, comments, follows } = body;
	if ([likes, comments, follows].some((value) => typeof value !== "boolean")) {
		return c.json({ error: "Send likes, comments and follows as true or false." }, 400);
	}

	await c.env.DB.prepare("UPDATE auth_users SET notify_likes = ?, notify_comments = ?, notify_follows = ? WHERE id = ?")
		.bind(Number(likes), Number(comments), Number(follows), c.get("user")!.id)
		.run();
	return c.json({ likes, comments, follows });
});
