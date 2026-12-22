import { deliverNotification, type NotificationQueue } from "./notifications";

/** SQL condition that is true when neither side has blocked the other. Binds the viewer id twice. */
export const notBlocked = (userColumn: string): string =>
  `NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.user_id = ? AND b.target_id = ${userColumn})
    OR (b.target_id = ? AND b.user_id = ${userColumn}))`;

/** Binds the viewer id once. */
export const notMuted = (userColumn: string): string =>
  `NOT EXISTS (SELECT 1 FROM mutes mu WHERE mu.user_id = ? AND mu.target_id = ${userColumn})`;

const PREFERENCE = { like: "notify_likes", comment: "notify_comments", follow: "notify_follows" } as const;

/** Queue when configured; keep the local/test fallback synchronous and use the same idempotent delivery code. */
export const notify = async (
  db: D1Database,
  type: keyof typeof PREFERENCE,
  actorId: string,
  userId: string,
  postId: string | null = null,
  queue?: NotificationQueue,
): Promise<void> => {
  if (actorId === userId) return;

  const job = {
    id: crypto.randomUUID(),
    userId,
    actorId,
    type,
    postId,
    createdAt: new Date().toISOString(),
  };

  if (queue) {
    await queue.send(job);
    return;
  }
  await deliverNotification(db, job);
};
