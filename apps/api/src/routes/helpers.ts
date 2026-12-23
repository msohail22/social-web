import type { Context } from "hono";
import type { AppEnv } from "../types/bindings";

export const PAGE_SIZE = 20;

export const readJson = async (c: Context<AppEnv>): Promise<Record<string, unknown>> => {
  const body = await c.req.json().catch(() => null);
  return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
};

export const encodeCursor = (createdAt: string, id: string): string => createdAt + "|" + id;

export const decodeCursor = (cursor: string | undefined): [string, string] | null => {
  const [createdAt, id] = cursor?.split("|") ?? [];
  return createdAt && id ? [createdAt, id] : null;
};

/** Convert plain user input into safe FTS5 prefix terms; raw operators are never passed through. */
export const toFtsQuery = (query: string): string => {
  const tokens = query.normalize("NFKC").match(/[\p{L}\p{N}_]+/gu) ?? [];
  return tokens.slice(0, 8).map((token) => '"' + token.replace(/"/g, '""') + '"*').join(" AND ");
};

/** Escapes LIKE wildcards for any legacy pattern matches. */
export const likePattern = (query: string): string => "%" + query.replace(/[\\%_]/g, "\\$&") + "%";
