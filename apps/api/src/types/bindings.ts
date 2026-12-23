import type { AppQueue } from "../services/jobs";
import type { AuthUser } from "./auth";

export type ImagesBinding = {
  input(source: Uint8Array | ArrayBuffer | ReadableStream): {
    transform(options: { width?: number; height?: number; fit?: "scale-down" | "contain" | "cover" }): {
      output(options: { format: "image/webp"; quality?: number; anim?: boolean }): Promise<{
        response(options?: { headers?: HeadersInit }): Response;
      }>;
    };
  };
};

export type Bindings = {
  DB: D1Database;
  MEDIA: R2Bucket;
  FEED_CACHE: KVNamespace;
  POST_ROOMS?: DurableObjectNamespace;
  APP_QUEUE?: AppQueue;
  IMAGES?: ImagesBinding;
  ANALYTICS?: {
    writeDataPoint(data: {
      blobs?: string[];
      doubles?: number[];
      indexes?: string[];
    }): void;
  };
  FEED_TTL_SECONDS?: string;
  PROFILE_CACHE_TTL_SECONDS?: string;
  ALLOWED_ORIGINS?: string;
  RATE_LIMITS?: string;
  BLOCKED_TERMS?: string;
};

export type AppEnv = {
  Bindings: Bindings;
  Variables: {
    user: AuthUser | null;
  };
};
