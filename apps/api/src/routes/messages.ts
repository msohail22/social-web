import { Hono } from "hono";
import { requireAuth } from "../middleware";
import { notBlocked } from "../services/social";
import { publishConversationEvent } from "../services/realtime";
import { recordActivity } from "../services/activity";
import type { AppEnv } from "../types/bindings";
import { readJson, requestQueue } from "./helpers";

const MAX_MESSAGE_LENGTH = 2000;
export const messageRoutes = new Hono<AppEnv>();
messageRoutes.use("*", requireAuth);

messageRoutes.get("/", async (c) => {
  const viewerId = c.get("user")!.id;
  const { results } = await c.env.DB.prepare(
    `SELECT conversation.id, conversation.updated_at, otherUser.name, otherUser.username,
       (SELECT body FROM messages m WHERE m.conversation_id = conversation.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS preview,
       (SELECT created_at FROM messages m WHERE m.conversation_id = conversation.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_message_at,
       (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = conversation.id
          AND m.sender_id <> ? AND m.created_at > COALESCE(mine.last_read_at, '1970-01-01T00:00:00.000Z')) AS unread_count
     FROM conversation_members mine
     JOIN conversations conversation ON conversation.id = mine.conversation_id
     JOIN conversation_members theirs ON theirs.conversation_id = conversation.id AND theirs.user_id <> mine.user_id
     JOIN auth_users otherUser ON otherUser.id = theirs.user_id
     WHERE mine.user_id = ? AND otherUser.profile_hidden = 0 AND ${notBlocked("otherUser.id")}
     ORDER BY conversation.updated_at DESC LIMIT 100`,
  )
    .bind(viewerId, viewerId, viewerId, viewerId)
    .all<{
      id: string; updated_at: string; name: string; username: string;
      preview: string | null; last_message_at: string | null; unread_count: number;
    }>();

  return c.json({
    conversations: results.map((row) => ({
      id: row.id, name: row.name, username: row.username,
      preview: row.preview ?? "Start the conversation",
      updatedAt: row.last_message_at ?? row.updated_at,
      unreadCount: row.unread_count,
    })),
  });
});

/** Create or retrieve the unique one-to-one conversation with another user. */
messageRoutes.post("/with/:username", async (c) => {
  const viewerId = c.get("user")!.id;
  const username = c.req.param("username");
  const other = await c.env.DB.prepare(
    `SELECT id, name, username FROM auth_users
     WHERE username = ? AND profile_hidden = 0 AND ${notBlocked("id")}`,
  )
    .bind(username, viewerId, viewerId)
    .first<{ id: string; name: string; username: string }>();

  if (!other) return c.json({ error: "User not found." }, 404);
  if (other.id === viewerId) return c.json({ error: "You cannot message yourself." }, 400);

  const directKey = [viewerId, other.id].sort().join(":");
  let conversation = await c.env.DB.prepare("SELECT id FROM conversations WHERE direct_key = ?")
    .bind(directKey)
    .first<{ id: string }>();

  if (!conversation) {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    await c.env.DB.prepare(
      "INSERT OR IGNORE INTO conversations (id, direct_key, created_at, updated_at) VALUES (?, ?, ?, ?)",
    ).bind(id, directKey, now, now).run();
    conversation = await c.env.DB.prepare("SELECT id FROM conversations WHERE direct_key = ?")
      .bind(directKey)
      .first<{ id: string }>();
  }
  if (!conversation) return c.json({ error: "Could not create the conversation." }, 500);

  // Also repairs memberships after a concurrent create-or-fetch race.
  await c.env.DB.prepare(
    "INSERT OR IGNORE INTO conversation_members (conversation_id, user_id) VALUES (?, ?), (?, ?)",
  ).bind(conversation.id, viewerId, conversation.id, other.id).run();

  return c.json({ conversation: { id: conversation.id, user: { name: other.name, username: other.username } } }, 201);
});

const findOtherParticipant = async (db: D1Database, conversationId: string, viewerId: string) =>
  db.prepare(
    `SELECT other_user.id, other_user.name, other_user.username
     FROM conversation_members mine
     JOIN conversation_members theirs ON theirs.conversation_id = mine.conversation_id AND theirs.user_id <> mine.user_id
     JOIN auth_users other_user ON other_user.id = theirs.user_id
     WHERE mine.conversation_id = ? AND mine.user_id = ? AND other_user.profile_hidden = 0
       AND ${notBlocked("other_user.id")}`,
  )
    .bind(conversationId, viewerId, viewerId, viewerId)
    .first<{ id: string; name: string; username: string }>();

/** Fetch recent messages and advance this user's read marker. */
messageRoutes.get("/:id", async (c) => {
  const viewerId = c.get("user")!.id;
  const id = c.req.param("id");
  const other = await findOtherParticipant(c.env.DB, id, viewerId);
  if (!other) return c.json({ error: "Conversation not found." }, 404);

  const readAt = new Date().toISOString();
  await c.env.DB.prepare(
    "UPDATE conversation_members SET last_read_at = ? WHERE conversation_id = ? AND user_id = ?",
  ).bind(readAt, id, viewerId).run();

  const { results } = await c.env.DB.prepare(
    `SELECT m.id, m.body, m.created_at, m.sender_id, u.name, u.username
     FROM messages m JOIN auth_users u ON u.id = m.sender_id
     WHERE m.conversation_id = ? ORDER BY m.created_at DESC, m.id DESC LIMIT 100`,
  )
    .bind(id)
    .all<{ id: string; body: string; created_at: string; sender_id: string; name: string; username: string }>();

  return c.json({
    conversation: { id, user: { name: other.name, username: other.username } },
    messages: results.reverse().map((row) => ({
      id: row.id, body: row.body, createdAt: row.created_at,
      mine: row.sender_id === viewerId, author: { name: row.name, username: row.username },
    })),
  });
});

messageRoutes.post("/:id", async (c) => {
  const viewerId = c.get("user")!.id;
  const id = c.req.param("id");
  const other = await findOtherParticipant(c.env.DB, id, viewerId);
  if (!other) return c.json({ error: "Conversation not found." }, 404);

  const body = await readJson(c);
  const messageBody = typeof body.body === "string" ? body.body.trim() : "";
  if (!messageBody) return c.json({ error: "Write a message first." }, 400);
  if (messageBody.length > MAX_MESSAGE_LENGTH) {
    return c.json({ error: `Messages are limited to ${MAX_MESSAGE_LENGTH} characters.` }, 400);
  }

  const createdAt = new Date().toISOString();
  const message = { id: crypto.randomUUID(), body: messageBody, createdAt };
  await c.env.DB.prepare(
    "INSERT INTO messages (id, conversation_id, sender_id, body, created_at) VALUES (?, ?, ?, ?, ?)",
  ).bind(message.id, id, viewerId, messageBody, createdAt).run();
  await c.env.DB.prepare("UPDATE conversations SET updated_at = ? WHERE id = ?").bind(createdAt, id).run();
  await recordActivity(c.env.DB, requestQueue(c), viewerId, "message.sent", id);
  await publishConversationEvent(c.env, { type: "message.created", conversationId: id, occurredAt: createdAt, data: { messageId: message.id } });

  return c.json({
    message: {
      ...message, mine: true,
      author: { name: c.get("user")!.name, username: c.get("user")!.username },
    },
  }, 201);
});

messageRoutes.put("/:id/read", async (c) => {
  const viewerId = c.get("user")!.id;
  const id = c.req.param("id");
  if (!(await findOtherParticipant(c.env.DB, id, viewerId))) {
    return c.json({ error: "Conversation not found." }, 404);
  }
  await c.env.DB.prepare(
    "UPDATE conversation_members SET last_read_at = ? WHERE conversation_id = ? AND user_id = ?",
  ).bind(new Date().toISOString(), id, viewerId).run();
  return c.json({ ok: true });
});
