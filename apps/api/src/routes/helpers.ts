import type { Context } from "hono";
import type { AppEnv } from "../types/bindings";

export const PAGE_SIZE = 20;

export const readJson = async (c: Context<AppEnv>): Promise<Record<string, unknown>> => {
	const body = await c.req.json().catch(() => null);
	return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
};

export const encodeCursor = (createdAt: string, id: string): string => `${createdAt}|${id}`;

export const decodeCursor = (cursor: string | undefined): [string, string] | null => {
	const [createdAt, id] = cursor?.split("|") ?? [];
	return createdAt && id ? [createdAt, id] : null;
};

/** Escapes LIKE wildcards so user input is matched literally. Pair with ESCAPE '\\'. */
export const likePattern = (query: string): string => `%${query.replace(/[\\%_]/g, "\\$&")}%`;
