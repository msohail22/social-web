export type NotificationJob = {
  id: string;
  userId: string;
  actorId: string;
  type: "like" | "comment" | "follow";
  postId: string | null;
  createdAt: string;
};

export type NotificationQueue = {
  send(message: NotificationJob): Promise<void>;
};

/** Idempotent delivery: the stable job id is also the notification primary key. */
export const deliverNotification = async (db: D1Database, job: NotificationJob): Promise<void> => {
  if (job.actorId === job.userId) return;

  const preference = {
    like: "notify_likes",
    comment: "notify_comments",
    follow: "notify_follows",
  }[job.type];

  await db
    .prepare(
      `INSERT OR IGNORE INTO notifications (id, user_id, actor_id, type, post_id, created_at)
       SELECT ?, id, ?, ?, ?, ? FROM auth_users WHERE id = ? AND ${preference} = 1`,
    )
    .bind(job.id, job.actorId, job.type, job.postId, job.createdAt, job.userId)
    .run();
};
