import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../types/bindings";

/** Requests allowed per minute. Override with RATE_LIMITS, e.g. "post=20,like=100". */
const DEFAULT_LIMITS = { auth: 10, post: 10, comment: 20, like: 60, follow: 30, report: 10, media: 20, message: 30 };

type Category = keyof typeof DEFAULT_LIMITS;

const limitFor = (category: Category, overrides = ""): number => {
  const value = overrides.split(",").find((entry) => entry.trim().startsWith(`${category}=`));
  return Number(value?.split("=")[1]) || DEFAULT_LIMITS[category];
};

const categoryFor = (method: string, path: string): Category | null => {
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return null;
  if (/\/auth\/sign-(in|up)$/.test(path)) return "auth";
  if (path.endsWith("/posts")) return "post";
  if (path.endsWith("/comments")) return "comment";
  if (path.endsWith("/like")) return "like";
  if (path.endsWith("/follow")) return "follow";
  if (path.endsWith("/report")) return "report";
  if (path === "/api/v1/messages" || path.includes("/messages/")) return "message";
  if (path.endsWith("/media") || path.includes("/media/")) return "media";
  return null;
};

/** Fixed one-minute window, counted per signed-in user, or per IP when signed out. */
export const rateLimit: MiddlewareHandler<AppEnv> = async (c, next) => {
  const category = categoryFor(c.req.method, c.req.path);
  if (!category) return next();

  const who = category !== "auth" && c.get("user")?.id;
  const key = `${category}:${who || c.req.header("cf-connecting-ip") || "local"}`;
  const now = Date.now();
  const window = Math.floor(now / 60_000);

  const row = await c.env.DB.prepare(
    `INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1)
     ON CONFLICT (key) DO UPDATE SET
       count = CASE WHEN window_start = excluded.window_start THEN count + 1 ELSE 1 END,
       window_start = excluded.window_start
     RETURNING count`,
  )
    .bind(key, window)
    .first<{ count: number }>();

  if (row && row.count > limitFor(category, c.env.RATE_LIMITS)) {
    c.header("Retry-After", String(60 - Math.floor((now % 60_000) / 1000)));
    return c.json({ error: "Too many requests. Try again in a minute." }, 429);
  }

  await next();
};
