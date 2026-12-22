import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../types/bindings";

export const isAllowedOrigin = (origin: string, requestUrl: string, allowed = ""): boolean =>
	origin === new URL(requestUrl).origin ||
	allowed.split(",").map((value) => value.trim()).includes(origin);

/** Rejects state-changing requests sent by other websites. */
export const rejectForeignOrigin: MiddlewareHandler<AppEnv> = async (c, next) => {
	const origin = c.req.header("origin");
	const changesState = !["GET", "HEAD", "OPTIONS"].includes(c.req.method);

	if (changesState && origin && !isAllowedOrigin(origin, c.req.url, c.env.ALLOWED_ORIGINS)) {
		return c.json({ error: "Origin not allowed." }, 403);
	}

	await next();
};
