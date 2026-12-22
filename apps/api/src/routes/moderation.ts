import { Hono } from "hono";
import { requireAuth } from "../middleware";
import type { AppEnv } from "../types/bindings";
import { readJson } from "./helpers";

export const moderationRoutes = new Hono<AppEnv>();

moderationRoutes.use("*", requireAuth);
moderationRoutes.use("*", async (c, next) => {
	if (!c.get("user")!.isAdmin) return c.json({ error: "Moderators only." }, 403);
	await next();
});

moderationRoutes.get("/reports", async (c) => {
	const { results } = await c.env.DB.prepare(
		`SELECT r.id, r.reason, r.created_at AS createdAt, p.id AS postId, p.content, u.username AS author
		 FROM reports r JOIN posts p ON p.id = r.post_id JOIN auth_users u ON u.id = p.author_id
		 WHERE r.status = 'open' ORDER BY r.created_at LIMIT 100`,
	).all();
	return c.json({ reports: results });
});

moderationRoutes.post("/reports/:id", async (c) => {
	const { action } = await readJson(c);
	if (action !== "hide" && action !== "dismiss") return c.json({ error: "Choose hide or dismiss." }, 400);

	const report = await c.env.DB.prepare("SELECT post_id FROM reports WHERE id = ?")
		.bind(c.req.param("id"))
		.first<{ post_id: string }>();
	if (!report) return c.json({ error: "Report not found." }, 404);

	if (action === "hide") {
		await c.env.DB.prepare("UPDATE posts SET hidden = 1 WHERE id = ?").bind(report.post_id).run();
		await c.env.DB.prepare("UPDATE reports SET status = 'hidden' WHERE post_id = ?").bind(report.post_id).run();
	} else {
		await c.env.DB.prepare("UPDATE reports SET status = 'dismissed' WHERE id = ?").bind(c.req.param("id")).run();
	}
	return c.json({ ok: true });
});
