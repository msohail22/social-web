import { Hono } from "hono";
import { cors } from "hono/cors";
import { attachAuthUser } from "./middleware";
import { requestLog } from "./middleware/request-log";
import { isAllowedOrigin, rejectForeignOrigin } from "./middleware/origin";
import { authRoutes } from "./routes/auth/auth.routes";
import { API_BASE_PATH, authPath } from "./routes/paths";
import { rateLimit } from "./middleware/rate-limit";
import { analyticsRoutes } from "./routes/analytics";
import { mediaRoutes } from "./routes/media";
import { messageRoutes } from "./routes/messages";
import { moderationRoutes } from "./routes/moderation";
import { notificationRoutes } from "./routes/notifications";
import { postRoutes } from "./routes/posts";
import { realtimeRoutes } from "./routes/realtime";
import { userRoutes } from "./routes/users";
import { deliverNotification } from "./services/notifications";
import { applyFeedFanout } from "./services/feed-fanout";
import { processMediaThumbnail } from "./services/media-processing";
import type { ActivityJob, AppJob } from "./services/jobs";
import type { Bindings, AppEnv } from "./types/bindings";
export const app = new Hono<AppEnv>();

app.use(
  "*",
  cors({
    origin: (origin, c) => (isAllowedOrigin(origin, c.req.url, c.env.ALLOWED_ORIGINS) ? origin : null),
    allowHeaders: ["Content-Type"],
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    credentials: true,
  }),
);

app.use("*", rejectForeignOrigin);
app.use("*", attachAuthUser);
app.use("*", requestLog);
app.use("*", rateLimit);

app.get("/", (c) => c.redirect(authPath("/sign-in")));
app.get(`${API_BASE_PATH}/health`, (c) => c.json({ ok: true }));
app.get(`${API_BASE_PATH}/message`, (c) => c.text("Social Web API"));

app.route(authPath(), authRoutes);
app.route(`${API_BASE_PATH}/posts`, postRoutes);
app.route(`${API_BASE_PATH}/users`, userRoutes);
app.route(`${API_BASE_PATH}/notifications`, notificationRoutes);
app.route(`${API_BASE_PATH}/moderation`, moderationRoutes);
app.route(`${API_BASE_PATH}/media`, mediaRoutes);
app.route(`${API_BASE_PATH}/messages`, messageRoutes);
app.route(`${API_BASE_PATH}/realtime`, realtimeRoutes);
app.route(`${API_BASE_PATH}/analytics`, analyticsRoutes);

app.get("/message", (c) => c.redirect(`${API_BASE_PATH}/message`));
app.get("/auth/*", (c) => c.redirect(`${API_BASE_PATH}${c.req.path}`));
app.get("/signup", (c) => c.redirect(authPath("/sign-up")));
app.get("/login", (c) => c.redirect(authPath("/sign-in")));
app.get("/logout", (c) => c.redirect(authPath("/logout")));

app.notFound((c) => c.json({ error: "Not found" }, 404));
app.onError((error, c) => {
  console.error(JSON.stringify({
    level: "error",
    event: "http.unhandled_error",
    requestId: c.res.headers.get("X-Request-ID"),
    method: c.req.method,
    path: new URL(c.req.url).pathname,
    message: error instanceof Error ? error.message : "Unknown error",
  }));
  return c.json({ error: "Internal server error." }, 500);
});

/** Queue handlers for notifications, activity, feed fan-out and server-side media previews. */
export const queue = async (batch: MessageBatch<AppJob>, env: Bindings): Promise<void> => {
  for (const message of batch.messages) {
    const job = message.body;
    const startedAt = Date.now();
    try {
      if (job.type === "notification") {
        await deliverNotification(env.DB, job.payload);
      } else if (job.type === "activity") {
        const activity: ActivityJob = job.payload;
        await env.DB.prepare(
          "INSERT OR IGNORE INTO activity_events (id, actor_id, event_type, target_id, created_at) VALUES (?, ?, ?, ?, ?)",
        ).bind(activity.id, activity.actorId, activity.eventType, activity.targetId, activity.createdAt).run();
      } else if (job.type === "feed.fanout") {
        await applyFeedFanout(env.DB, job.payload);
      } else if (job.type === "media.process") {
        await processMediaThumbnail(env, job.payload.mediaId);
      }
      message.ack();
      const durationMs = Date.now() - startedAt;
      console.log(JSON.stringify({
        level: "info",
        event: "queue.job_processed",
        queue: batch.queue,
        jobType: job.type,
        requestId: job.traceId ?? null,
        status: "success",
        durationMs,
      }));
      writeQueueMetric(env, batch.queue, job, "success", durationMs);
    } catch (error) {
      const durationMs = Date.now() - startedAt;
      console.error(JSON.stringify({
        level: "error",
        event: "queue.job_failed",
        queue: batch.queue,
        jobType: job.type,
        requestId: job.traceId ?? null,
        durationMs,
        message: error instanceof Error ? error.message : "Unknown error",
      }));
      writeQueueMetric(env, batch.queue, job, "failure", durationMs);
      message.retry();
    }
  }
};

const writeQueueMetric = (
  env: Bindings,
  queueName: string,
  job: AppJob,
  outcome: "success" | "failure",
  durationMs: number,
): void => {
  try {
    env.ANALYTICS?.writeDataPoint({
      blobs: [queueName, job.type, outcome],
      doubles: [durationMs],
      indexes: job.traceId ? [job.traceId] : undefined,
    });
  } catch (error) {
    console.warn(JSON.stringify({
      level: "warn",
      event: "analytics.queue_write_failed",
      requestId: job.traceId ?? null,
      message: error instanceof Error ? error.message : "Unknown error",
    }));
  }
};

/** Remove abandoned media uploads, expired sessions and old fixed-window rate-limit rows. */
export const scheduled = async (_event: ScheduledController, env: Bindings): Promise<void> => {
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { results } = await env.DB.prepare(
    "SELECT object_key, thumbnail_key FROM media WHERE post_id IS NULL AND created_at < ?",
  ).bind(cutoff).all<{ object_key: string; thumbnail_key: string | null }>();

  for (const row of results) {
    await env.MEDIA.delete(row.object_key);
    if (row.thumbnail_key) await env.MEDIA.delete(row.thumbnail_key);
  }

  await env.DB.prepare("DELETE FROM media WHERE post_id IS NULL AND created_at < ?").bind(cutoff).run();
  await env.DB.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(new Date().toISOString()).run();
  await env.DB.prepare("DELETE FROM rate_limits WHERE window_start < ?")
    .bind(Math.floor(Date.now() / 60_000) - 2).run();
};

