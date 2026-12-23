import { Hono } from "hono";
import { requireAuth } from "../middleware";
import type { AppEnv } from "../types/bindings";

export const analyticsRoutes = new Hono<AppEnv>();
analyticsRoutes.use("*", requireAuth);
analyticsRoutes.use("*", async (c, next) => {
  if (!c.get("user")!.isAdmin) return c.json({ error: "Administrators only." }, 403);
  await next();
});

/** Admin-only aggregated metrics. Raw user data is never included in the response. */
analyticsRoutes.get("/overview", async (c) => {
  const parsedDays = Number(c.req.query("days") ?? "30");
  const days = [7, 30, 90].includes(parsedDays) ? parsedDays : 30;
  const to = new Date().toISOString();
  const from = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

  const [newUsers, posts, follows, likes, comments, activeUsers, daily] = await Promise.all([
    c.env.DB.prepare("SELECT COUNT(*) AS value FROM auth_users WHERE created_at >= ? AND created_at < ?")
      .bind(from, to).first<{ value: number }>(),
    c.env.DB.prepare("SELECT COUNT(*) AS value FROM posts WHERE created_at >= ? AND created_at < ?")
      .bind(from, to).first<{ value: number }>(),
    c.env.DB.prepare("SELECT COUNT(*) AS value FROM follows WHERE created_at >= ? AND created_at < ?")
      .bind(from, to).first<{ value: number }>(),
    c.env.DB.prepare("SELECT COUNT(*) AS value FROM post_likes WHERE created_at >= ? AND created_at < ?")
      .bind(from, to).first<{ value: number }>(),
    c.env.DB.prepare("SELECT COUNT(*) AS value FROM comments WHERE created_at >= ? AND created_at < ?")
      .bind(from, to).first<{ value: number }>(),
    c.env.DB.prepare(
      `SELECT COUNT(DISTINCT actor_id) AS value FROM (
         SELECT author_id AS actor_id FROM posts WHERE created_at >= ? AND created_at < ?
         UNION SELECT user_id FROM post_likes WHERE created_at >= ? AND created_at < ?
         UNION SELECT author_id FROM comments WHERE created_at >= ? AND created_at < ?
         UNION SELECT follower_id FROM follows WHERE created_at >= ? AND created_at < ?
       ) WHERE actor_id IS NOT NULL`,
    ).bind(from, to, from, to, from, to, from, to).first<{ value: number }>(),
    c.env.DB.prepare(
      `SELECT day,
         SUM(users) AS users, SUM(posts) AS posts, SUM(follows) AS follows,
         SUM(likes) AS likes, SUM(comments) AS comments
       FROM (
         SELECT date(created_at) AS day, COUNT(*) AS users, 0 AS posts, 0 AS follows, 0 AS likes, 0 AS comments
           FROM auth_users WHERE created_at >= ? AND created_at < ? GROUP BY date(created_at)
         UNION ALL
         SELECT date(created_at), 0, COUNT(*), 0, 0, 0
           FROM posts WHERE created_at >= ? AND created_at < ? GROUP BY date(created_at)
         UNION ALL
         SELECT date(created_at), 0, 0, COUNT(*), 0, 0
           FROM follows WHERE created_at >= ? AND created_at < ? GROUP BY date(created_at)
         UNION ALL
         SELECT date(created_at), 0, 0, 0, COUNT(*), 0
           FROM post_likes WHERE created_at >= ? AND created_at < ? GROUP BY date(created_at)
         UNION ALL
         SELECT date(created_at), 0, 0, 0, 0, COUNT(*)
           FROM comments WHERE created_at >= ? AND created_at < ? GROUP BY date(created_at)
       ) GROUP BY day ORDER BY day ASC`,
    ).bind(from, to, from, to, from, to, from, to, from, to)
      .all<{ day: string; users: number; posts: number; follows: number; likes: number; comments: number }>(),
  ]);

  return c.json({
    range: { from, to, days },
    totals: {
      newUsers: newUsers?.value ?? 0,
      posts: posts?.value ?? 0,
      follows: follows?.value ?? 0,
      likes: likes?.value ?? 0,
      comments: comments?.value ?? 0,
      activeUsers: activeUsers?.value ?? 0,
    },
    daily: daily.results,
  });
});
