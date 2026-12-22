import type { NotificationQueue } from "../services/notifications";
import type { AuthUser } from "./auth";

export type Bindings = {
  DB: D1Database;
  MEDIA: R2Bucket;
  FEED_CACHE: KVNamespace;
  FEED_TTL_SECONDS?: string;
  NOTIFICATION_QUEUE?: NotificationQueue;
  /** Comma-separated origins allowed to call the API from another origin. */
  ALLOWED_ORIGINS?: string;
  RATE_LIMITS?: string;
  /** Comma-separated words or phrases that may not be posted. */
  BLOCKED_TERMS?: string;
};

export type AppEnv = {
  Bindings: Bindings;
  Variables: {
    user: AuthUser | null;
  };
};
