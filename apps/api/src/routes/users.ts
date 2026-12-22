import { Hono } from "hono";
import { requireAuth } from "../middleware";
import { notBlocked, notify } from "../services/social";
import type { AppEnv } from "../types/bindings";
import { likePattern, PAGE_SIZE, readJson } from "./helpers";

type UserRow = {
  id: string; name: string; username: string; bio: string;
  followers: number; following: number; posts: number; is_following: number;
  mutuals: number; is_blocked: number; is_muted: number;
};

const SELECT_USERS = `
  SELECT u.id, u.name, u.username, u.bio,
    (SELECT COUNT(*) FROM follows f WHERE f.following_id = u.id) AS followers,
    (SELECT COUNT(*) FROM follows f WHERE f.follower_id = u.id) AS following,
    (SELECT COUNT(*) FROM posts p WHERE p.author_id = u.id AND p.hidden = 0) AS posts,
    EXISTS (SELECT 1 FROM follows f WHERE f.follower_id = ? AND f.following_id = u.id) AS is_following,
    (SELECT COUNT(*) FROM follows mine JOIN follows theirs ON theirs.follower_id = mine.following_id
      WHERE mine.follower_id = ? AND theirs.following_id = u.id) AS mutuals,
    EXISTS (SELECT 1 FROM blocks x WHERE x.user_id = ? AND x.target_id = u.id) AS is_blocked,
    EXISTS (SELECT 1 FROM mutes y WHERE y.user_id = ? AND y.target_id = u.id) AS is_muted
  FROM auth_users u
`;

const toProfile = (row: UserRow, viewerId: string) => ({
  name: row.name, username: row.username, bio: row.bio,
  followerCount: row.followers, followingCount: row.following, postCount: row.posts,
  isFollowing: Boolean(row.is_following), isMe: row.id === viewerId,
  mutualCount: row.mutuals, isBlocked: Boolean(row.is_blocked), isMuted: Boolean(row.is_muted),
});

const listUsers = async (db: D1Database, viewerId: string, clause: string, ...params: (string | number)[]) => {
  const { results } = await db.prepare(`${SELECT_USERS} ${clause}`)
    .bind(viewerId, viewerId, viewerId, viewerId, ...params).all<UserRow>();
  return results.map((row) => toProfile(row, viewerId));
};

const findUser = async (db: D1Database, viewerId: string, username: string) => {
  const row = await db.prepare(
    `${SELECT_USERS} WHERE u.username = ? AND u.profile_hidden = 0
      AND NOT EXISTS (SELECT 1 FROM blocks z WHERE z.user_id = u.id AND z.target_id = ?)`,
  )
    .bind(viewerId, viewerId, viewerId, viewerId, username, viewerId)
    .first<UserRow & { id: string }>();
  return row ? { id: row.id, profile: toProfile(row, viewerId) } : null;
};

export const userRoutes = new Hono<AppEnv>();
userRoutes.use("*", requireAuth);

userRoutes.get("/", async (c) => {
  const query = c.req.query("q")?.trim().replace(/^@/, "");
  if (!query) return c.json({ users: [] });
  const users = await listUsers(
    c.env.DB, c.get("user")!.id,
    `WHERE u.profile_hidden = 0 AND (u.name LIKE ? ESCAPE '\\' OR u.username LIKE ? ESCAPE '\\')
      AND ${notBlocked("u.id")} ORDER BY u.username LIMIT ${PAGE_SIZE}`,
    likePattern(query), likePattern(query), c.get("user")!.id, c.get("user")!.id,
  );
  return c.json({ users });
});

userRoutes.get("/suggestions", async (c) => {
  const viewerId = c.get("user")!.id;
  const users = await listUsers(
    c.env.DB, viewerId,
    `WHERE u.id <> ? AND u.profile_hidden = 0
      AND u.id NOT IN (SELECT following_id FROM follows WHERE follower_id = ?)
      AND ${notBlocked("u.id")}
      ORDER BY mutuals DESC, followers DESC, u.username LIMIT 5`,
    viewerId, viewerId, viewerId, viewerId,
  );
  return c.json({ users });
});

userRoutes.patch("/me", async (c) => {
  const viewerId = c.get("user")!.id;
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

  return c.json({ user: (await findUser(c.env.DB, viewerId, username))!.profile });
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
  return c.json({ ok: true });
});

userRoutes.get("/:username", async (c) => {
  const found = await findUser(c.env.DB, c.get("user")!.id, c.req.param("username"));
  return found ? c.json({ user: found.profile }) : c.json({ error: "User not found." }, 404);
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
    await notify(c.env.DB, "follow", viewerId, found.id, null, c.env.NOTIFICATION_QUEUE);
  } else {
    await c.env.DB.prepare("DELETE FROM follows WHERE follower_id = ? AND following_id = ?")
      .bind(viewerId, found.id).run();
  }
  return c.json({ user: (await findUser(c.env.DB, viewerId, username))!.profile });
});

for (const [action, table] of [["block", "blocks"], ["mute", "mutes"]] as const) {
  userRoutes.on(["PUT", "DELETE"], `/:username/${action}`, async (c) => {
    const viewerId = c.get("user")!.id;
    const username = c.req.param("username") ?? "";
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
      }
    } else {
      await c.env.DB.prepare(`DELETE FROM ${table} WHERE user_id = ? AND target_id = ?`)
        .bind(viewerId, found.id).run();
    }
    return c.json({ user: (await findUser(c.env.DB, viewerId, username))!.profile });
  });
}

for (const kind of ["followers", "following"] as const) {
  userRoutes.get(`/:username/${kind}`, async (c) => {
    const viewerId = c.get("user")!.id;
    const found = await findUser(c.env.DB, viewerId, c.req.param("username") ?? "");
    if (!found) return c.json({ error: "User not found." }, 404);
    const [match, other] = kind === "followers" ? ["following_id", "follower_id"] : ["follower_id", "following_id"];
    const offset = Math.max(0, Math.trunc(Number(c.req.query("offset"))) || 0);
    const users = await listUsers(
      c.env.DB, viewerId,
      `WHERE u.profile_hidden = 0 AND u.id IN (SELECT ${other} FROM follows WHERE ${match} = ?)
        AND ${notBlocked("u.id")} ORDER BY u.username LIMIT ${PAGE_SIZE + 1} OFFSET ?`,
      found.id, viewerId, viewerId, offset,
    );
    return c.json({ users: users.slice(0, PAGE_SIZE), nextOffset: users.length > PAGE_SIZE ? offset + PAGE_SIZE : null });
  });
}
