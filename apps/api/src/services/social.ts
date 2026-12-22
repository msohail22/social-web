/** SQL condition that is true when neither side has blocked the other. Binds the viewer id twice. */
export const notBlocked = (userColumn: string): string =>
	`NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.user_id = ? AND b.target_id = ${userColumn})
		OR (b.target_id = ? AND b.user_id = ${userColumn}))`;

/** Binds the viewer id once. */
export const notMuted = (userColumn: string): string =>
	`NOT EXISTS (SELECT 1 FROM mutes mu WHERE mu.user_id = ? AND mu.target_id = ${userColumn})`;

const PREFERENCE = { like: "notify_likes", comment: "notify_comments", follow: "notify_follows" } as const;

/** Creates a notification unless it is your own action or the recipient turned that kind off. */
export const notify = async (
	db: D1Database,
	type: keyof typeof PREFERENCE,
	actorId: string,
	userId: string,
	postId: string | null = null,
): Promise<void> => {
	if (actorId === userId) return;

	await db
		.prepare(
			`INSERT OR IGNORE INTO notifications (id, user_id, actor_id, type, post_id, created_at)
			 SELECT ?, id, ?, ?, ?, ? FROM auth_users WHERE id = ? AND ${PREFERENCE[type]} = 1`,
		)
		.bind(crypto.randomUUID(), actorId, type, postId, new Date().toISOString(), userId)
		.run();
};
