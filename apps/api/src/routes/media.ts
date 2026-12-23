import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { requireAuth } from "../middleware";
import { enqueueMediaThumbnail } from "../services/media-processing";
import { notBlocked } from "../services/social";
import type { AppEnv } from "../types/bindings";

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_THUMBNAIL_BYTES = 1024 * 1024;

/** Detect supported image types from their signatures, not client-supplied MIME headers. */
const sniff = (bytes: Uint8Array): { type: string; ext: string } | null => {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { type: "image/jpeg", ext: "jpg" };
  if (bytes[0] === 0x89 && ascii(1, 4) === "PNG") return { type: "image/png", ext: "png" };
  if (ascii(0, 4) === "GIF8") return { type: "image/gif", ext: "gif" };
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return { type: "image/webp", ext: "webp" };
  return null;
};

export const mediaRoutes = new Hono<AppEnv>();
mediaRoutes.use("*", requireAuth);

mediaRoutes.post(
  "/",
  bodyLimit({ maxSize: MAX_IMAGE_BYTES, onError: (c) => c.json({ error: "Images are limited to 5 MB." }, 413) }),
  async (c) => {
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    const kind = sniff(bytes);
    if (!kind) return c.json({ error: "Upload a JPEG, PNG, GIF or WebP image." }, 415);

    const userId = c.get("user")!.id;
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const key = userId + "/" + now.slice(0, 10) + "/" + id + "." + kind.ext;

    await c.env.MEDIA.put(key, bytes, { httpMetadata: { contentType: kind.type } });
    try {
      await c.env.DB.prepare(
        "INSERT INTO media (id, user_id, object_key, content_type, created_at) VALUES (?, ?, ?, ?, ?)",
      ).bind(id, userId, key, kind.type, now).run();
    } catch (error) {
      await c.env.MEDIA.delete(key).catch(() => {});
      throw error;
    }

    // GIFs are preserved as animated originals. Other formats are transformed server-side when Images is bound.
    const thumbnailStatus = kind.type === "image/gif"
      ? "skipped"
      : await enqueueMediaThumbnail(c.env, id, c.res.headers.get("X-Request-ID") ?? undefined);
    return c.json({ id, thumbnailStatus }, 201);
  },
);

/** Manual thumbnail upload remains available as a fallback for local/offline tooling. */
mediaRoutes.put(
  "/:id/thumbnail",
  bodyLimit({ maxSize: MAX_THUMBNAIL_BYTES, onError: (c) => c.json({ error: "Thumbnails are limited to 1 MB." }, 413) }),
  async (c) => {
    const userId = c.get("user")!.id;
    const id = c.req.param("id");
    const media = await c.env.DB.prepare(
      "SELECT thumbnail_key FROM media WHERE id = ? AND user_id = ? AND post_id IS NULL",
    ).bind(id, userId).first<{ thumbnail_key: string | null }>();
    if (!media) return c.json({ error: "Image not found." }, 404);

    const bytes = new Uint8Array(await c.req.arrayBuffer());
    const kind = sniff(bytes);
    if (!kind) return c.json({ error: "Upload a valid JPEG, PNG, GIF or WebP thumbnail." }, 415);

    const key = userId + "/thumbnails/" + id + "." + kind.ext;
    await c.env.MEDIA.put(key, bytes, { httpMetadata: { contentType: kind.type } });
    await c.env.DB.prepare(
      "UPDATE media SET thumbnail_key = ?, thumbnail_content_type = ?, thumbnail_status = 'ready', thumbnail_error = NULL WHERE id = ? AND user_id = ? AND post_id IS NULL",
    ).bind(key, kind.type, id, userId).run();
    if (media.thumbnail_key && media.thumbnail_key !== key) {
      await c.env.MEDIA.delete(media.thumbnail_key).catch(() => {});
    }
    return c.json({ ok: true });
  },
);

/** Unattached files are private to their uploader; attached files follow post visibility. */
mediaRoutes.get("/:id", async (c) => {
  const viewerId = c.get("user")!.id;
  const row = await c.env.DB.prepare(
    `SELECT m.object_key, m.content_type, m.thumbnail_key, m.thumbnail_content_type
     FROM media m LEFT JOIN posts p ON p.id = m.post_id LEFT JOIN auth_users owner ON owner.id = p.author_id
     WHERE m.id = ? AND (
       (m.post_id IS NULL AND m.user_id = ?)
       OR (p.hidden = 0 AND owner.profile_hidden = 0 AND p.author_id IS NOT NULL AND ${notBlocked("p.author_id")})
     )`,
  )
    .bind(c.req.param("id"), viewerId, viewerId, viewerId)
    .first<{
      object_key: string; content_type: string;
      thumbnail_key: string | null; thumbnail_content_type: string | null;
    }>();

  if (!row) return c.json({ error: "Image not found." }, 404);
  const wantsThumbnail = c.req.query("variant") === "thumbnail";
  const thumbnail = wantsThumbnail && Boolean(row.thumbnail_key);
  const object = await c.env.MEDIA.get(thumbnail ? row.thumbnail_key! : row.object_key);
  if (!object) return c.json({ error: "Image not found." }, 404);

  return new Response(object.body, {
    headers: {
      "Content-Type": thumbnail ? row.thumbnail_content_type ?? row.content_type : row.content_type,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": wantsThumbnail && !row.thumbnail_key ? "private, no-store" : thumbnail ? "private, max-age=3600" : "private, max-age=300",
    },
  });
});
