import type { AuthUser } from "../../types/auth";
import { toAuthUser } from "./auth.repository";

/** Only a hash of each token is stored, so a database leak does not leak usable sessions. */
const hashToken = async (token: string): Promise<string> => {
	const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
	return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
};

export const createSession = async (db: D1Database, userId: string, maxAgeSeconds: number): Promise<string> => {
	const token = `${crypto.randomUUID()}${crypto.randomUUID()}`;
	const expiresAt = new Date(Date.now() + maxAgeSeconds * 1000).toISOString();

	await db
		.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
		.bind(await hashToken(token), userId, expiresAt)
		.run();

	return token;
};

export const findSessionUser = async (db: D1Database, token: string): Promise<AuthUser | null> => {
	const row = await db
		.prepare(
			`SELECT u.* FROM sessions s JOIN auth_users u ON u.id = s.user_id
			 WHERE s.token_hash = ? AND s.expires_at > ?`,
		)
		.bind(await hashToken(token), new Date().toISOString())
		.first<Parameters<typeof toAuthUser>[0]>();

	return row ? toAuthUser(row) : null;
};

export const deleteSession = async (db: D1Database, token: string): Promise<void> => {
	await db.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await hashToken(token)).run();
};
