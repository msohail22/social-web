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
    `SELECT r.id, 'post' AS targetType, r.reason, r.created_at AS createdAt,
            p.id AS targetId, p.content, u.username AS author
     FROM reports r
     JOIN posts p ON p.id = r.post_id
     JOIN auth_users u ON u.id = p.author_id
     WHERE r.status = 'open'
     UNION ALL
     SELECT r.id, r.target_type AS targetType, r.reason, r.created_at AS createdAt,
            r.target_id AS targetId,
            CASE WHEN r.target_type = 'comment' THEN comment.content ELSE 'Profile report' END AS content,
            CASE WHEN r.target_type = 'comment' THEN commentAuthor.username ELSE profile.username END AS author
     FROM content_reports r
     LEFT JOIN comments comment ON r.target_type = 'comment' AND comment.id = r.target_id
     LEFT JOIN auth_users commentAuthor ON commentAuthor.id = comment.author_id
     LEFT JOIN auth_users profile ON r.target_type = 'profile' AND profile.id = r.target_id
     WHERE r.status = 'open'
     ORDER BY createdAt ASC LIMIT 100`,
  ).all();
  return c.json({ reports: results });
});

moderationRoutes.post("/reports/:id", async (c) => {
  const { action } = await readJson(c);
  if (action !== "hide" && action !== "dismiss") {
    return c.json({ error: "Choose hide or dismiss." }, 400);
  }

  const id = c.req.param("id");
  const postReport = await c.env.DB.prepare("SELECT post_id FROM reports WHERE id = ?")
    .bind(id).first<{ post_id: string }>();

  if (postReport) {
    if (action === "hide") {
      await c.env.DB.prepare("UPDATE posts SET hidden = 1 WHERE id = ?").bind(postReport.post_id).run();
      await c.env.DB.prepare("UPDATE reports SET status = 'hidden' WHERE post_id = ?").bind(postReport.post_id).run();
    } else {
      await c.env.DB.prepare("UPDATE reports SET status = 'dismissed' WHERE id = ?").bind(id).run();
    }
    return c.json({ ok: true });
  }

  const contentReport = await c.env.DB.prepare(
    "SELECT target_type, target_id FROM content_reports WHERE id = ?",
  ).bind(id).first<{ target_type: "comment" | "profile"; target_id: string }>();
  if (!contentReport) return c.json({ error: "Report not found." }, 404);

  if (action === "hide") {
    if (contentReport.target_type === "comment") {
      await c.env.DB.prepare("UPDATE comments SET hidden = 1 WHERE id = ?").bind(contentReport.target_id).run();
    } else {
      await c.env.DB.prepare("UPDATE auth_users SET profile_hidden = 1 WHERE id = ?").bind(contentReport.target_id).run();
    }
    await c.env.DB.prepare(
      "UPDATE content_reports SET status = 'hidden' WHERE target_type = ? AND target_id = ?",
    ).bind(contentReport.target_type, contentReport.target_id).run();
  } else {
    await c.env.DB.prepare("UPDATE content_reports SET status = 'dismissed' WHERE id = ?").bind(id).run();
  }
  return c.json({ ok: true });
});
