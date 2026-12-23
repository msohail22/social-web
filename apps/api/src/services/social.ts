import type { AppQueue } from "./jobs";
import type { NotificationJob } from "./notifications";
import { deliverNotification } from "./notifications";

/** SQL condition that is true when neither side has blocked the other. Binds the viewer id twice. */
export const notBlocked = (userColumn: string): string =>
  `NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.user_id = ? AND b.target_id = ${userColumn})
    OR (b.target_id = ? AND b.user_id = ${userColumn}))`;

/** Binds the viewer id once. */
export const notMuted = (userColumn: string): string =>
  `NOT EXISTS (SELECT 1 FROM mutes mu WHERE mu.user_id = ? AND mu.target_id = ${userColumn})`;

export const notify = async (
  db: D1Database,
  type: NotificationJob["type"],
  actorId: string,
  userId: string,
  postId: string | null = null,
  queue?: AppQueue,
): Promise<void> => {
  if (actorId === userId) return;
  const payload: NotificationJob = {
    id: crypto.randomUUID(), userId, actorId, type, postId, createdAt: new Date().toISOString(),
  };
  if (queue) {
    try {
      await queue.send({ type: "notification", payload });
      return;
    } catch (error) {
      console.error(JSON.stringify({
        level: "error",
        event: "queue.notification_send_failed",
        message: error instanceof Error ? error.message : "Unknown error",
      }));
    }
  }
  await deliverNotification(db, payload);
};
