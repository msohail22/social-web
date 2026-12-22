import type { AppQueue, FeedFanoutJob } from "./jobs";

export const applyFeedFanout = async (db: D1Database, job: FeedFanoutJob): Promise<void> => {
  await db.prepare(
    `INSERT OR IGNORE INTO feed_inbox(user_id, post_id, created_at)
     SELECT follower_id, ?, ? FROM follows WHERE following_id = ?
     UNION ALL SELECT ?, ?, ?`,
  ).bind(job.postId, job.createdAt, job.authorId, job.authorId, job.postId, job.createdAt).run();
};

export const enqueueFeedFanout = async (
  db: D1Database,
  queue: AppQueue | undefined,
  job: FeedFanoutJob,
): Promise<void> => {
  if (queue) {
    try {
      await queue.send({ type: "feed.fanout", payload: job });
      return;
    } catch (error) {
      console.error(JSON.stringify({
        level: "error",
        event: "queue.feed_fanout_send_failed",
        postId: job.postId,
        message: error instanceof Error ? error.message : "Unknown error",
      }));
    }
  }
  await applyFeedFanout(db, job);
};
