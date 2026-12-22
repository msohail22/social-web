import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../types/bindings";

/** Structured request telemetry without logging cookies, tokens, bodies or query strings. */
export const requestLog: MiddlewareHandler<AppEnv> = async (c, next) => {
  const startedAt = Date.now();
  const requestId = c.req.header("cf-ray") ?? crypto.randomUUID();
  c.header("X-Request-ID", requestId);

  try {
    await next();
  } finally {
    const durationMs = Date.now() - startedAt;
    const path = new URL(c.req.url).pathname;
    const status = c.res.status;
    const userId = c.get("user")?.id ?? null;

    console.log(JSON.stringify({
      level: status >= 500 ? "error" : "info",
      event: "http.request",
      requestId,
      method: c.req.method,
      path,
      status,
      durationMs,
      userId,
    }));

    try {
      c.env.ANALYTICS?.writeDataPoint({
        blobs: [c.req.method, path, String(status)],
        doubles: [durationMs],
        indexes: [requestId],
      });
    } catch (error) {
      console.warn(JSON.stringify({
        level: "warn",
        event: "analytics.write_failed",
        requestId,
        message: error instanceof Error ? error.message : "Unknown error",
      }));
    }
  }
};
