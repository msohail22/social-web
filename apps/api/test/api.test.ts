import { Database } from "bun:sqlite";
import { beforeEach, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { app } from "../src/index";

/** Just enough of the D1 interface, backed by in-memory SQLite. */
const createDb = () => {
	const sqlite = new Database(":memory:");
	sqlite.run("PRAGMA foreign_keys = ON");
	const dir = `${import.meta.dir}/../migrations`;
	for (const file of readdirSync(dir).sort()) sqlite.run(readFileSync(`${dir}/${file}`, "utf8"));

	const statement = (sql: string, params: any[] = []) => ({
		bind: (...values: any[]) => statement(sql, values),
		run: async () => sqlite.query(sql).run(...params),
		first: async () => sqlite.query(sql).get(...params),
		all: async () => ({ results: sqlite.query(sql).all(...params) }),
	});
	return { prepare: (sql: string) => statement(sql) };
};

const createStore = () => {
	const files = new Map<string, Uint8Array>();
	return {
		put: async (key: string, value: Uint8Array) => void files.set(key, value),
		get: async (key: string) => (files.has(key) ? { body: files.get(key) } : null),
	};
};

const createCache = () => {
	const values = new Map<string, string>();
	return {
		put: async (key: string, value: string) => void values.set(key, value),
		get: async (key: string) => (values.has(key) ? JSON.parse(values.get(key)!) : null),
	};
};

let env: { DB: any; RATE_LIMITS: string; MEDIA: unknown; FEED_CACHE: unknown };
beforeEach(() => {
	env = { DB: createDb(), RATE_LIMITS: "auth=1000,post=1000", MEDIA: createStore(), FEED_CACHE: createCache() };
});

const call = async (path: string, method = "GET", cookie = "", body?: unknown, headers: Record<string, string> = {}) => {
	const response = await app.request(
		`http://localhost/api/v1${path}`,
		{
			method,
			headers: { Accept: "application/json", "Content-Type": "application/json", Cookie: cookie, ...headers },
			body: body ? JSON.stringify(body) : undefined,
		},
		env as never,
	);
	return { status: response.status, headers: response.headers, data: (await response.json()) as any };
};

const signUp = async (name: string) => {
	const res = await call("/auth/sign-up", "POST", "", { name, email: `${name}@x.test`, password: "password123" });
	expect(res.status).toBe(201);
	return { cookie: res.headers.get("set-cookie")!.split(";")[0]!, username: res.data.user.username as string };
};

test("sign out revokes the session on the server", async () => {
	const a = await signUp("a");
	expect((await call("/auth/me", "GET", a.cookie)).status).toBe(200);
	await call("/auth/logout", "POST", a.cookie);
	expect((await call("/auth/me", "GET", a.cookie)).status).toBe(401);
});

test("anonymous requests and made-up cookies are rejected", async () => {
	expect((await call("/posts")).status).toBe(401);
	expect((await call("/users/suggestions", "GET", "social_web_session=forged")).status).toBe(401);
});

test("other websites cannot write or read cross-origin", async () => {
	const a = await signUp("a");
	const evil = { Origin: "https://evil.test" };
	const write = await call("/posts", "POST", a.cookie, { content: "x" }, evil);
	expect(write.status).toBe(403);
	const read = await call("/posts", "GET", a.cookie, undefined, evil);
	expect(read.headers.get("access-control-allow-origin")).toBeNull();
});

test("follow, feed, like and comment", async () => {
	const a = await signUp("alice");
	const b = await signUp("bob");
	const post = (await call("/posts", "POST", b.cookie, { content: "hello", tags: ["#React", "bad tag"] })).data.post;
	expect(post.tags).toEqual(["react"]);
	expect((await call("/posts?scope=feed", "GET", a.cookie)).data.posts).toHaveLength(0);

	await call(`/users/${b.username}/follow`, "PUT", a.cookie);
	const again = await call(`/users/${b.username}/follow`, "PUT", a.cookie);
	expect(again.data.user.followerCount).toBe(1);
	expect((await call("/posts?scope=feed", "GET", a.cookie)).data.posts).toHaveLength(1);

	await call(`/posts/${post.id}/like`, "PUT", a.cookie);
	expect((await call(`/posts/${post.id}/like`, "PUT", a.cookie)).data.post.likeCount).toBe(1);
	expect((await call(`/posts/${post.id}/like`, "DELETE", a.cookie)).data.post.likeCount).toBe(0);
	await call(`/posts/${post.id}/comments`, "POST", a.cookie, { content: "nice" });
	expect((await call(`/posts/${post.id}`, "GET", b.cookie)).data.post.commentCount).toBe(1);

	const followers = await call(`/users/${b.username}/followers`, "GET", b.cookie);
	expect(followers.data.users[0].username).toBe(a.username);
	expect(followers.data.users[0].email).toBeUndefined();
});

test("pagination returns every post exactly once", async () => {
	const a = await signUp("a");
	for (let i = 0; i < 45; i++) await call("/posts", "POST", a.cookie, { content: `post ${i}` });

	const seen: string[] = [];
	let cursor: string | null = "";
	while (cursor !== null) {
		const res: any = await call(`/posts?scope=feed&cursor=${encodeURIComponent(cursor)}`, "GET", a.cookie);
		seen.push(...res.data.posts.map((p: any) => p.id));
		cursor = res.data.nextCursor;
	}
	expect(seen).toHaveLength(45);
	expect(new Set(seen).size).toBe(45);
});

test("validation, search wildcards and username rules", async () => {
	const a = await signUp("a");
	const b = await signUp("b");
	expect((await call("/posts", "POST", a.cookie, { content: "  " })).status).toBe(400);
	await call("/posts", "POST", a.cookie, { content: "plain" });
	expect((await call("/posts?q=%25", "GET", a.cookie)).data.posts).toHaveLength(0);
	await call("/users/me", "PATCH", a.cookie, { name: "A", username: "taken" });
	expect((await call("/users/me", "PATCH", b.cookie, { name: "B", username: "taken" })).status).toBe(409);
	expect((await call(`/users/taken/follow`, "PUT", a.cookie)).status).toBe(400);
});

test("notifications respect preferences and are not duplicated", async () => {
	const a = await signUp("a");
	const b = await signUp("b");
	await call(`/users/${b.username}/follow`, "PUT", a.cookie);
	await call(`/users/${b.username}/follow`, "DELETE", a.cookie);
	await call(`/users/${b.username}/follow`, "PUT", a.cookie);
	expect((await call("/notifications", "GET", b.cookie)).data.notifications).toHaveLength(1);

	await call("/notifications/preferences", "PUT", b.cookie, { likes: false, comments: true, follows: true });
	const post = (await call("/posts", "POST", b.cookie, { content: "hi" })).data.post;
	await call(`/posts/${post.id}/like`, "PUT", a.cookie);
	await call(`/posts/${post.id}/comments`, "POST", a.cookie, { content: "yo" });
	const list = (await call("/notifications", "GET", b.cookie)).data.notifications;
	expect(list.map((n: any) => n.type).sort()).toEqual(["comment", "follow"]);
});

test("blocking hides each side from the other and mute hides from the feed", async () => {
	const a = await signUp("a");
	const b = await signUp("b");
	const post = (await call("/posts", "POST", b.cookie, { content: "hi" })).data.post;

	await call(`/users/${b.username}/mute`, "PUT", a.cookie);
	expect((await call("/posts", "GET", a.cookie)).data.posts).toHaveLength(0);
	await call(`/users/${b.username}/mute`, "DELETE", a.cookie);

	await call(`/users/${b.username}/block`, "PUT", a.cookie);
	expect((await call(`/posts/${post.id}`, "GET", a.cookie)).status).toBe(404);
	expect((await call(`/users/${a.username}`, "GET", b.cookie)).status).toBe(404);
	expect((await call(`/users/${a.username}/follow`, "PUT", b.cookie)).status).toBe(404);
	expect((await call(`/users/${b.username}`, "GET", a.cookie)).data.user.isBlocked).toBe(true);
});

test("bookmarks, reports and moderation", async () => {
	const a = await signUp("a");
	const b = await signUp("b");
	const post = (await call("/posts", "POST", b.cookie, { content: "hi" })).data.post;

	await call(`/posts/${post.id}/bookmark`, "PUT", a.cookie);
	expect((await call("/posts?scope=bookmarks", "GET", a.cookie)).data.posts).toHaveLength(1);

	await call(`/posts/${post.id}/report`, "POST", a.cookie, { reason: "spam" });
	await call(`/posts/${post.id}/report`, "POST", a.cookie, { reason: "spam" });
	expect((await call("/moderation/reports", "GET", a.cookie)).status).toBe(403);

	await env.DB.prepare("UPDATE auth_users SET is_admin = 1 WHERE username = ?").bind(a.username).run();
	const reports = (await call("/moderation/reports", "GET", a.cookie)).data.reports;
	expect(reports).toHaveLength(1);
	await call(`/moderation/reports/${reports[0].id}`, "POST", a.cookie, { action: "hide" });
	expect((await call(`/posts/${post.id}`, "GET", b.cookie)).status).toBe(404);
});

test("rate limits and repeat posts", async () => {
	const a = await signUp("a");
	await call("/posts", "POST", a.cookie, { content: "same" });
	expect((await call("/posts", "POST", a.cookie, { content: "same" })).status).toBe(409);

	env.RATE_LIMITS = "post=2";
	const limited = await call("/posts", "POST", a.cookie, { content: "other" });
	expect(limited.status).toBe(429);
	expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
});

const upload = (cookie: string, bytes: number[] | Uint8Array) =>
	app.request(
		"http://localhost/api/v1/media",
		{ method: "POST", headers: { Accept: "application/json", Cookie: cookie }, body: new Uint8Array(bytes) },
		env as never,
	);

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

test("image uploads are checked, private until posted, and follow post visibility", async () => {
	const a = await signUp("a");
	const b = await signUp("b");
	expect((await upload(a.cookie, [60, 115, 118, 103])).status).toBe(415);
	expect((await upload(a.cookie, new Uint8Array(5 * 1024 * 1024 + 1))).status).toBe(413);

	const { id } = (await (await upload(a.cookie, PNG)).json()) as { id: string };
	const view = (cookie: string) =>
		app.request(`http://localhost/api/v1/media/${id}`, { headers: { Cookie: cookie } }, env as never);
	expect((await view(b.cookie)).status).toBe(404);
	expect((await call("/posts", "POST", b.cookie, { content: "mine", imageIds: [id] })).status).toBe(400);

	const post = (await call("/posts", "POST", a.cookie, { content: "", imageIds: [id] })).data.post;
	expect(post.imageIds).toEqual([id]);
	expect((await view(b.cookie)).headers.get("content-type")).toBe("image/png");

	await call(`/users/${b.username}/block`, "PUT", a.cookie);
	expect((await view(b.cookie)).status).toBe(404);
});

test("feed ranks liked posts higher and stays stable across pages", async () => {
	const a = await signUp("a");
	const ids: string[] = [];
	for (let i = 0; i < 25; i++) {
		ids.push((await call("/posts", "POST", a.cookie, { content: `n${i}` })).data.post.id);
		// Spread posts a minute apart so that the ranking has something to order.
		await env.DB.prepare("UPDATE posts SET created_at = ? WHERE id = ?")
			.bind(new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(), ids[i])
			.run();
	}
	await call(`/posts/${ids[0]}/like`, "PUT", a.cookie);

	const first = (await call("/posts?scope=feed", "GET", a.cookie)).data;
	expect(first.posts[0].id).toBe(ids[0]);

	await call(`/posts/${ids[1]}/like`, "PUT", a.cookie);
	const second = (await call(`/posts?scope=feed&cursor=${first.nextCursor}`, "GET", a.cookie)).data;
	const seen = [...first.posts, ...second.posts].map((p: any) => p.id);
	expect(new Set(seen).size).toBe(25);
	expect(second.nextCursor).toBeNull();
});
