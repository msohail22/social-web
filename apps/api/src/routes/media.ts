import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { requireAuth } from "../middleware";
import { notBlocked } from "../services/social";
import type { AppEnv } from "../types/bindings";

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** The type comes from the file's first bytes, never from what the client claims. */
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
		const key = `${userId}/${now.slice(0, 10)}/${id}.${kind.ext}`;

		await c.env.MEDIA.put(key, bytes, { httpMetadata: { contentType: kind.type } });
		await c.env.DB.prepare("INSERT INTO media (id, user_id, object_key, content_type, created_at) VALUES (?, ?, ?, ?, ?)")
			.bind(id, userId, key, kind.type, now)
			.run();

		return c.json({ id }, 201);
	},
);

/** Visible to its uploader until posted, then to whoever can see the post. */
mediaRoutes.get("/:id", async (c) => {
	const viewerId = c.get("user")!.id;
	const row = await c.env.DB.prepare(
		`SELECT m.object_key, m.content_type FROM media m LEFT JOIN posts p ON p.id = m.post_id
		 WHERE m.id = ? AND (
			(m.post_id IS NULL AND m.user_id = ?)
			OR (p.hidden = 0 AND ${notBlocked("p.author_id")})
		 )`,
	)
		.bind(c.req.param("id"), viewerId, viewerId, viewerId)
		.first<{ object_key: string; content_type: string }>();

	const object = row ? await c.env.MEDIA.get(row.object_key) : null;
	if (!row || !object) return c.json({ error: "Image not found." }, 404);

	return new Response(object.body, {
		headers: {
			"Content-Type": row.content_type,
			"X-Content-Type-Options": "nosniff",
			"Cache-Control": "private, max-age=300",
		},
	});
});
