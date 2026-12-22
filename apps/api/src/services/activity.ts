import type { ActivityJob, AppQueue } from "./jobs";

const writeActivity = async (db: D1Database, payload: ActivityJob): Promise<void> => {
  await db.prepare(
    "INSERT OR IGNORE INTO activity_events (id, actor_id, event_type, target_id, created_at) VALUES (?, ?, ?, ?, ?)",
  ).bind(payload.id, payload.actorId, payload.eventType, payload.targetId, payload.createdAt).run();
};

export const recordActivity = async (
  db: D1Database,
  queue: AppQueue | undefined,
  actorId: string | null,
  eventType: string,
  targetId: string | null = null,
): Promise<void> => {
  const payload: ActivityJob = {
    id: crypto.randomUUID(), actorId, eventType, targetId, createdAt: new Date().toISOString(),
  };
  if (queue) {
    try {
      await queue.send({ type: "activity", payload });
      return;
    } catch (error) {
      console.error(JSON.stringify({
        level: "error",
        event: "queue.activity_send_failed",
        message: error instanceof Error ? error.message : "Unknown error",
      }));
    }
  }
  await writeActivity(db, payload);
};
