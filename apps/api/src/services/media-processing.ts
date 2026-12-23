import type { Bindings } from "../types/bindings";

/**
 * Generate a WebP preview using Cloudflare Images from private R2 bytes.
 * GIF originals are deliberately left untouched so animated uploads keep their animation.
 */
export const processMediaThumbnail = async (
  env: Pick<Bindings, "DB" | "MEDIA" | "IMAGES">,
  mediaId: string,
): Promise<"ready" | "skipped" | "pending"> => {
  if (!env.IMAGES) return "pending";

  const media = await env.DB.prepare(
    `SELECT id, user_id, object_key, content_type, thumbnail_key, thumbnail_status
     FROM media WHERE id = ?`,
  ).bind(mediaId).first<{
    id: string;
    user_id: string;
    object_key: string;
    content_type: string;
    thumbnail_key: string | null;
    thumbnail_status: string;
  }>();

  if (!media) return "skipped";
  if (media.thumbnail_status === "ready" && media.thumbnail_key) return "ready";
  if (media.content_type === "image/gif") {
    await env.DB.prepare(
      "UPDATE media SET thumbnail_status = 'skipped', thumbnail_error = NULL WHERE id = ?",
    ).bind(mediaId).run();
    return "skipped";
  }

  await env.DB.prepare(
    "UPDATE media SET thumbnail_status = 'processing', thumbnail_error = NULL WHERE id = ?",
  ).bind(mediaId).run();

  let newKey: string | null = null;
  try {
    const original = await env.MEDIA.get(media.object_key);
    if (!original) throw new Error("Original media object was not found in R2.");

    const sourceBytes = new Uint8Array(await original.arrayBuffer());
    const output = await env.IMAGES.input(sourceBytes)
      .transform({ width: 480, height: 480, fit: "scale-down" })
      .output({ format: "image/webp", quality: 78, anim: true });
    const response = output.response({
      headers: { "Cache-Control": "private, max-age=300" },
    });
    if (!response.ok) throw new Error("Cloudflare Images could not generate the thumbnail.");

    const thumbnailBytes = new Uint8Array(await response.arrayBuffer());
    if (!thumbnailBytes.length || thumbnailBytes.length > 1024 * 1024) {
      throw new Error("Generated thumbnail is empty or exceeds 1 MB.");
    }

    newKey = media.user_id + "/thumbnails/" + media.id + ".webp";
    await env.MEDIA.put(newKey, thumbnailBytes, {
      httpMetadata: { contentType: "image/webp" },
    });

    const updated = await env.DB.prepare(
      `UPDATE media SET thumbnail_key = ?, thumbnail_content_type = 'image/webp',
         thumbnail_status = 'ready', thumbnail_error = NULL
       WHERE id = ?`,
    ).bind(newKey, mediaId).run();

    // A zero-row update can happen if the media record was removed while processing.
    if (updated.meta?.changes === 0) {
      await env.MEDIA.delete(newKey);
      return "skipped";
    }

    if (media.thumbnail_key && media.thumbnail_key !== newKey) {
      await env.MEDIA.delete(media.thumbnail_key).catch((error) => {
        console.warn(JSON.stringify({
          level: "warn",
          event: "media.old_thumbnail_delete_failed",
          mediaId,
          message: error instanceof Error ? error.message : "Unknown error",
        }));
      });
    }
    return "ready";
  } catch (error) {
    if (newKey) await env.MEDIA.delete(newKey).catch(() => {});
    const message = error instanceof Error ? error.message : "Unknown thumbnail processing error";
    await env.DB.prepare(
      "UPDATE media SET thumbnail_status = 'failed', thumbnail_error = ? WHERE id = ?",
    ).bind(message.slice(0, 300), mediaId).run();
    throw error;
  }
};

/** Queue when configured; fall back to inline processing in single-process development. */
export const enqueueMediaThumbnail = async (
  env: Pick<Bindings, "DB" | "MEDIA" | "IMAGES" | "APP_QUEUE">,
  mediaId: string,
  traceId?: string,
): Promise<"ready" | "skipped" | "pending"> => {
  if (!env.IMAGES) return "pending";

  if (env.APP_QUEUE) {
    try {
      await env.APP_QUEUE.send({ type: "media.process", payload: { mediaId }, traceId });
      return "pending";
    } catch (error) {
      console.error(JSON.stringify({
        level: "error",
        event: "queue.media_send_failed",
        mediaId,
        message: error instanceof Error ? error.message : "Unknown error",
      }));
    }
  }

  return processMediaThumbnail(env, mediaId);
};
