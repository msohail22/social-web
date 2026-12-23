import { Hono } from "hono";
import { requireAuth } from "../middleware";
import { notBlocked } from "../services/social";
import type { AppEnv } from "../types/bindings";

export const realtimeRoutes = new Hono<AppEnv>();
realtimeRoutes.use("*", requireAuth);

realtimeRoutes.get("/posts/:postId", async (c) => {
  if (c.req.header("upgrade")?.toLowerCase() !== "websocket") {
    return c.json({ error: "A WebSocket upgrade is required." }, 426);
  }
  if (!c.env.POST_ROOMS) return c.json({ error: "Realtime service is not configured." }, 503);

  const viewerId = c.get("user")!.id;
  const postId = c.req.param("postId");
  const visible = await c.env.DB.prepare(
    `SELECT p.id FROM posts p JOIN auth_users u ON u.id = p.author_id
     WHERE p.id = ? AND p.hidden = 0 AND u.profile_hidden = 0 AND ${notBlocked("p.author_id")}`,
  ).bind(postId, viewerId, viewerId).first();
  if (!visible) return c.json({ error: "Post not found." }, 404);

  const id = c.env.POST_ROOMS.idFromName(postId);
  return c.env.POST_ROOMS.get(id).fetch("https://post-room.internal/ws", c.req.raw);
});


realtimeRoutes.get("/conversations/:conversationId", async (c) => {
  if (c.req.header("upgrade")?.toLowerCase() !== "websocket") {
    return c.json({ error: "A WebSocket upgrade is required." }, 426);
  }
  if (!c.env.POST_ROOMS) return c.json({ error: "Realtime service is not configured." }, 503);

  const viewerId = c.get("user")!.id;
  const conversationId = c.req.param("conversationId");
  const membership = await c.env.DB.prepare(
    `SELECT other_user.id FROM conversation_members mine
     JOIN conversation_members theirs ON theirs.conversation_id = mine.conversation_id AND theirs.user_id <> mine.user_id
     JOIN auth_users other_user ON other_user.id = theirs.user_id
     WHERE mine.conversation_id = ? AND mine.user_id = ? AND other_user.profile_hidden = 0
       AND ${notBlocked("other_user.id")}`,
  ).bind(conversationId, viewerId, viewerId, viewerId).first();
  if (!membership) return c.json({ error: "Conversation not found." }, 404);

  const id = c.env.POST_ROOMS.idFromName(conversationId);
  return c.env.POST_ROOMS.get(id).fetch("https://post-room.internal/ws", c.req.raw);
});
