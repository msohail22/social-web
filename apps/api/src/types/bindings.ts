import type { AppQueue } from "../services/jobs";
import type { AuthUser } from "./auth";

export type Bindings = {
  DB: D1Database;
  MEDIA: R2Bucket;
  FEED_CACHE: KVNamespace;
  POST_ROOMS?: DurableObjectNamespace;
  APP_QUEUE?: AppQueue;
  ANALYTICS?: {
    writeDataPoint(data: {
      blobs?: string[];
      doubles?: number[];
      indexes?: string[];
    }): void;
  };
  FEED_TTL_SECONDS?: string;
  PROFILE_CACHE_TTL_SECONDS?: string;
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
