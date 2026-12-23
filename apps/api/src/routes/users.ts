import { Hono } from "hono";
import { requireAuth } from "../middleware";
import { notBlocked, notify } from "../services/social";
import { recordActivity } from "../services/activity";
import type { AppEnv } from "../types/bindings";
import { toFtsQuery, PAGE_SIZE, readJson, requestQueue } from "./helpers";

type UserRow = {
  id: string;
  name: string;
  username: string;
  bio: string;
  followers: number;
  following: number;
  posts: number;
  is_following: number;
  mutuals: number;
  is_blocked: number;
  is_muted: number;
};

const SELECT_USERS = `
  SELECT u.id, u.name, u.username, u.bio,
    u.follower_count AS followers,
    u.following_count AS following,
    u.post_count AS posts,
    EXISTS (SELECT 1 FROM follows f WHERE f.follower_id = ? AND f.following_id = u.id) AS is_following,
    (SELECT COUNT(*) FROM follows mine JOIN follows theirs ON theirs.follower_id = mine.following_id
      WHERE mine.follower_id = ? AND theirs.following_id = u.id) AS mutuals,
    EXISTS (SELECT 1 FROM blocks x WHERE x.user_id = ? AND x.target_id = u.id) AS is_blocked,
    EXISTS (SELECT 1 FROM mutes y WHERE y.user_id = ? AND y.target_id = u.id) AS is_muted
  FROM auth_users u
`;

const toProfile = (row: UserRow, viewerId: string) => ({
  name: row.name,
  username: row.username,
  bio: row.bio,
  followerCount: row.followers,
  followingCount: row.following,
  postCount: row.posts,
  isFollowing: Boolean(row.is_following),
  isMe: row.id === viewerId,
  mutualCount: row.mutuals,
  isBlocked: Boolean(row.is_blocked),
  isMuted: Boolean(row.is_muted),
});

const listUsers = async (
  db: D1Database,
  viewerId: string,
  clause: string,
  ...params: (string | number)[]
) => {
  const { results } = await db.prepare(`${SELECT_USERS} ${clause}`)
    .bind(viewerId, viewerId, viewerId, viewerId, ...params)
    .all<UserRow>();
  return results.map((row) => toProfile(row, viewerId));
};

const findUser = async (db: D1Database, viewerId: string, username: string) => {
  const row = await db.prepare(
    `${SELECT_USERS}
     WHERE u.username = ? AND u.profile_hidden = 0
       AND NOT EXISTS (SELECT 1 FROM blocks z WHERE z.user_id = u.id AND z.target_id = ?)`,
  )
    .bind(viewerId, viewerId, viewerId, viewerId, username, viewerId)
    .first<UserRow>();
  return row ? { id: row.id, profile: toProfile(row, viewerId) } : null;
};

export const userRoutes = new Hono<AppEnv>();
userRoutes.use("*", requireAuth);

userRoutes.get("/", async (c) => {
  const query = c.req.query("q")?.trim().replace(/^@/, "");
  if (!query) return c.json({ users: [], nextCursor: null });
  const viewerId = c.get("user")!.id;
  const cursor = c.req.query("cursor") ?? "";
  const fts = toFtsQuery(query);
  if (!fts) return c.json({ users: [], nextCursor: null });

  const { results } = await c.env.DB.prepare(
    `${SELECT_USERS}
     WHERE u.profile_hidden = 0
       AND EXISTS (
         SELECT 1 FROM search_documents_fts
         WHERE search_documents_fts MATCH ? AND target_type = 'user' AND target_id = u.id
       )
       AND ${notBlocked("u.id")}
       AND u.username > ?
     ORDER BY u.username LIMIT ${PAGE_SIZE + 1}`,
  ).bind(
    viewerId, viewerId, viewerId, viewerId,
    fts, viewerId, viewerId, cursor,
  ).all<UserRow>();

  const page = results.slice(0, PAGE_SIZE);
  return c.json({
    users: page.map((row) => toProfile(row, viewerId)),
    nextCursor: results.length > PAGE_SIZE ? page.at(-1)?.username ?? null : null,
  });
});

userRoutes.get("/suggestions", async (c) => {
  const viewerId = c.get("user")!.id;
  const offset = Math.max(0, Math.min(1000, Math.trunc(Number(c.req.query("offset"))) || 0));
  const users = await listUsers(
    c.env.DB,
    viewerId,
    `WHERE u.id <> ? AND u.profile_hidden = 0
       AND u.id NOT IN (SELECT following_id FROM follows WHERE follower_id = ?)
       AND ${notBlocked("u.id")}
     ORDER BY mutuals DESC, followers DESC, u.username LIMIT 6 OFFSET ${offset}`,
    viewerId, viewerId, viewerId, viewerId,
  );
  const page = users.slice(0, 5).map((person) => ({
    ...person,
    recommendationReason: person.mutualCount > 0
      ? { type: "mutual_followers" as const, count: person.mutualCount }
      : { type: "popular" as const, count: person.followerCount },
  }));
  return c.json({
    users: page,
    nextOffset: users.length > 5 ? offset + 5 : null,
  });
});

userRoutes.patch("/me", async (c) => {
  const viewerId = c.get("user")!.id;
  const previousUsername = c.get("user")!.username;
  const body = await readJson(c);
  const name = String(body.name ?? "").trim();
  const username = String(body.username ?? "").trim().toLowerCase();
  const bio = String(body.bio ?? "").trim();

  if (!name || name.length > 60) return c.json({ error: "Enter a name of up to 60 characters." }, 400);
  if (!/^[a-z0-9_]{3,30}$/.test(username) || username === "me" || username === "suggestions") {
    return c.json({ error: "Usernames need 3 to 30 letters, numbers or underscores." }, 400);
  }
  if (bio.length > 160) return c.json({ error: "Bios are limited to 160 characters." }, 400);

  try {
    await c.env.DB.prepare("UPDATE auth_users SET name = ?, username = ?, bio = ? WHERE id = ?")
      .bind(name, username, bio, viewerId).run();
  } catch (error) {
    if (String(error).includes("UNIQUE")) return c.json({ error: "That username is taken." }, 409);
    throw error;
  }

  await c.env.FEED_CACHE.delete("profile:v1:" + viewerId + ":" + previousUsername).catch(() => {});
  await c.env.FEED_CACHE.delete("profile:v1:" + viewerId + ":" + username).catch(() => {});
  await recordActivity(c.env.DB, requestQueue(c), viewerId, "profile.updated", viewerId);
  const found = await findUser(c.env.DB, viewerId, username);
  return found ? c.json({ user: found.profile }) : c.json({ error: "Profile could not be loaded." }, 500);
});

userRoutes.post("/:username/report", async (c) => {
  const viewerId = c.get("user")!.id;
  const found = await findUser(c.env.DB, viewerId, c.req.param("username"));
  if (!found) return c.json({ error: "User not found." }, 404);
  if (found.id === viewerId) return c.json({ error: "You cannot report yourself." }, 400);
  const reason = String((await readJson(c)).reason ?? "").trim();
  if (!reason || reason.length > 200) return c.json({ error: "Give a reason of up to 200 characters." }, 400);
  await c.env.DB.prepare(
    "INSERT OR IGNORE INTO content_reports (id, reporter_id, target_type, target_id, reason, created_at) VALUES (?, ?, 'profile', ?, ?, ?)",
  ).bind(crypto.randomUUID(), viewerId, found.id, reason, new Date().toISOString()).run();
  await recordActivity(c.env.DB, requestQueue(c), viewerId, "profile.reported", found.id);
  return c.json({ ok: true });
});

userRoutes.get("/:username", async (c) => {
  const viewerId = c.get("user")!.id;
  const username = c.req.param("username");
  const visible = await c.env.DB.prepare(
    "SELECT u.id FROM auth_users u WHERE u.username = ? AND u.profile_hidden = 0 AND NOT EXISTS (SELECT 1 FROM blocks z WHERE z.user_id = u.id AND z.target_id = ?)",
  ).bind(username, viewerId).first();
  if (!visible) return c.json({ error: "User not found." }, 404);
  const cacheKey = "profile:v1:" + viewerId + ":" + username;
  const cached = await c.env.FEED_CACHE.get<{ user: ReturnType<typeof toProfile> }>(cacheKey, "json").catch(() => null);
  if (cached) return c.json(cached);

  const found = await findUser(c.env.DB, viewerId, username);
  if (!found) return c.json({ error: "User not found." }, 404);

  const response = { user: found.profile };
  const configuredTtl = Number(c.env.PROFILE_CACHE_TTL_SECONDS) || 60;
  const ttl = Math.max(60, Math.min(300, configuredTtl));
  await c.env.FEED_CACHE.put(cacheKey, JSON.stringify(response), { expirationTtl: ttl }).catch((error) => {
    console.warn(JSON.stringify({
      level: "warn",
      event: "cache.profile_write_failed",
      message: error instanceof Error ? error.message : "Unknown error",
    }));
  });
  return c.json(response);
});

userRoutes.on(["PUT", "DELETE"], "/:username/follow", async (c) => {
  const viewerId = c.get("user")!.id;
  const username = c.req.param("username");
  const found = await findUser(c.env.DB, viewerId, username);
  if (!found) return c.json({ error: "User not found." }, 404);
  if (found.id === viewerId) return c.json({ error: "You cannot follow yourself." }, 400);

  if (c.req.method === "PUT") {
    if (found.profile.isBlocked) return c.json({ error: "Unblock this person first." }, 409);
    await c.env.DB.prepare("INSERT OR IGNORE INTO follows (follower_id, following_id, created_at) VALUES (?, ?, ?)")
      .bind(viewerId, found.id, new Date().toISOString()).run();
    await c.env.DB.prepare(
      "INSERT OR IGNORE INTO feed_inbox(user_id, post_id, created_at) SELECT ?, id, created_at FROM posts WHERE author_id = ? AND hidden = 0",
    ).bind(viewerId, found.id).run();
    const queue = requestQueue(c);
    await notify(c.env.DB, "follow", viewerId, found.id, null, queue);
    await c.env.FEED_CACHE.delete(`profile:v1:${viewerId}:${username}`).catch(() => {});
    await c.env.FEED_CACHE.delete(`profile:v1:${found.id}:${c.get("user")!.username}`).catch(() => {});
    await recordActivity(c.env.DB, queue, viewerId, "user.followed", found.id);
  } else {
    await c.env.DB.prepare("DELETE FROM follows WHERE follower_id = ? AND following_id = ?")
      .bind(viewerId, found.id).run();
    await c.env.DB.prepare(
      "DELETE FROM feed_inbox WHERE user_id = ? AND post_id IN (SELECT id FROM posts WHERE author_id = ?)",
    ).bind(viewerId, found.id).run();
    await c.env.FEED_CACHE.delete(`profile:v1:${viewerId}:${username}`).catch(() => {});
    await c.env.FEED_CACHE.delete(`profile:v1:${found.id}:${c.get("user")!.username}`).catch(() => {});
    await recordActivity(c.env.DB, requestQueue(c), viewerId, "user.unfollowed", found.id);
  }

  const refreshed = await findUser(c.env.DB, viewerId, username);
  return refreshed ? c.json({ user: refreshed.profile }) : c.json({ error: "User not found." }, 404);
});

for (const [action, table] of [["block", "blocks"], ["mute", "mutes"]] as const) {
  userRoutes.on(["PUT", "DELETE"], `/:username/${action}`, async (c) => {
    const viewerId = c.get("user")!.id;
    const username = c.req.param("username");
    const found = await findUser(c.env.DB, viewerId, username);
    if (!found) return c.json({ error: "User not found." }, 404);
    if (found.id === viewerId) return c.json({ error: `You cannot ${action} yourself.` }, 400);

    if (c.req.method === "PUT") {
      await c.env.DB.prepare(`INSERT OR IGNORE INTO ${table} (user_id, target_id) VALUES (?, ?)`)
        .bind(viewerId, found.id).run();
      if (action === "block") {
        await c.env.DB.prepare(
          "DELETE FROM follows WHERE (follower_id = ? AND following_id = ?) OR (follower_id = ? AND following_id = ?)",
        ).bind(viewerId, found.id, found.id, viewerId).run();
        await c.env.DB.prepare(
          "DELETE FROM feed_inbox WHERE (user_id = ? AND post_id IN (SELECT id FROM posts WHERE author_id = ?)) OR (user_id = ? AND post_id IN (SELECT id FROM posts WHERE author_id = ?))",
        ).bind(viewerId, found.id, found.id, viewerId).run();
      }
    } else {
      await c.env.DB.prepare(`DELETE FROM ${table} WHERE user_id = ? AND target_id = ?`)
        .bind(viewerId, found.id).run();
    }
    await c.env.FEED_CACHE.delete("profile:v1:" + viewerId + ":" + username).catch(() => {});
    await c.env.FEED_CACHE.delete("profile:v1:" + found.id + ":" + c.get("user")!.username).catch(() => {});
    await recordActivity(c.env.DB, requestQueue(c), viewerId, "user." + action, found.id);
    const refreshed = await findUser(c.env.DB, viewerId, username);
    return refreshed ? c.json({ user: refreshed.profile }) : c.json({ error: "User not found." }, 404);
  });
}

for (const kind of ["followers", "following"] as const) {
  userRoutes.get(`/:username/${kind}`, async (c) => {
    const viewerId = c.get("user")!.id;
    const found = await findUser(c.env.DB, viewerId, c.req.param("username"));
    if (!found) return c.json({ error: "User not found." }, 404);
    const [match, other] = kind === "followers"
      ? ["following_id", "follower_id"]
      : ["follower_id", "following_id"];
    const offset = Math.max(0, Math.min(10000, Math.trunc(Number(c.req.query("offset"))) || 0));
    const users = await listUsers(
      c.env.DB,
      viewerId,
      `WHERE u.profile_hidden = 0 AND u.id IN (SELECT ${other} FROM follows WHERE ${match} = ?)
        AND ${notBlocked("u.id")} ORDER BY u.username LIMIT ${PAGE_SIZE + 1} OFFSET ${offset}`,
      found.id, viewerId, viewerId,
    );
    return c.json({
      users: users.slice(0, PAGE_SIZE),
      nextOffset: users.length > PAGE_SIZE ? offset + PAGE_SIZE : null,
    });
  });
}
