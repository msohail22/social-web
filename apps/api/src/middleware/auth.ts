import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { Context, MiddlewareHandler } from "hono";
import { createSession, deleteSession, findSessionUser } from "../db/auth";
import { authPath } from "../routes/paths";
import type { AuthUser } from "../types/auth";
import type { AppEnv } from "../types/bindings";

const AUTH_COOKIE_NAME = "social_web_session";
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;

export const attachAuthUser: MiddlewareHandler<AppEnv> = async (c, next) => {
	const token = getCookie(c, AUTH_COOKIE_NAME);

	c.set("user", token ? await findSessionUser(c.env.DB, token) : null);

	await next();
};

export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
	if (!c.get("user")) {
		if (c.req.header("accept")?.includes("application/json")) {
			return c.json({ error: "Authentication required." }, 401);
		}

		return c.redirect(authPath("/sign-in"));
	}

	await next();
};

export const setAuthSession = async (c: Context<AppEnv>, user: AuthUser): Promise<void> => {
	const token = await createSession(c.env.DB, user.id, SESSION_MAX_AGE_SECONDS);

	setCookie(c, AUTH_COOKIE_NAME, token, {
		httpOnly: true,
		maxAge: SESSION_MAX_AGE_SECONDS,
		path: "/",
		sameSite: "Lax",
		secure: isSecureRequest(c),
	});

	c.set("user", user);
};

export const clearAuthSession = async (c: Context<AppEnv>): Promise<void> => {
	const token = getCookie(c, AUTH_COOKIE_NAME);

	if (token) {
		await deleteSession(c.env.DB, token);
	}

	deleteCookie(c, AUTH_COOKIE_NAME, { path: "/", secure: isSecureRequest(c) });
	c.set("user", null);
};

const isSecureRequest = (c: Context<AppEnv>): boolean => new URL(c.req.url).protocol === "https:";
