import type { NotificationJob } from "./notifications";

export type ActivityJob = {
  id: string;
  actorId: string | null;
  eventType: string;
  targetId: string | null;
  createdAt: string;
};

export type FeedFanoutJob = {
  postId: string;
  authorId: string;
  createdAt: string;
};

export type MediaProcessJob = {
  mediaId: string;
};

export type AppJob = (
  | { type: "notification"; payload: NotificationJob }
  | { type: "activity"; payload: ActivityJob }
  | { type: "feed.fanout"; payload: FeedFanoutJob }
  | { type: "media.process"; payload: MediaProcessJob }
) & { traceId?: string };

export type AppQueue = {
  send(message: AppJob): Promise<void>;
};
