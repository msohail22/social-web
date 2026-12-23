import { Database } from "bun:sqlite";
import { beforeEach, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { app, queue } from "../src/app";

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
	return { prepare: (sql: string) => statement(sql), exec: (sql: string) => sqlite.run(sql) };
};

const createStore = () => {
	const files = new Map<string, Uint8Array>();
	return {
		put: async (key: string, value: Uint8Array) => void files.set(key, value),
		get: async (key: string) => {
			const value = files.get(key);
			return value ? {
				body: value,
				arrayBuffer: async () => value.slice().buffer,
			} : null;
		},
		delete: async (key: string) => void files.delete(key),
	};
};

const createCache = () => {
	const values = new Map<string, string>();
	return {
		put: async (key: string, value: string) => void values.set(key, value),
		get: async (key: string) => (values.has(key) ? JSON.parse(values.get(key)!) : null),
		delete: async (key: string) => void values.delete(key),
	};
};

type MetricPoint = { blobs?: string[]; doubles?: number[]; indexes?: string[] };
let metricPoints: MetricPoint[];
let env: {
	DB: any;
	RATE_LIMITS: string;
	MEDIA: any;
	FEED_CACHE: any;
	IMAGES?: any;
	APP_QUEUE?: any;
	ANALYTICS: { writeDataPoint: (point: MetricPoint) => void };
};
beforeEach(() => {
	metricPoints = [];
	env = {
		DB: createDb(), RATE_LIMITS: "auth=1000,post=1000", MEDIA: createStore(), FEED_CACHE: createCache(),
		ANALYTICS: { writeDataPoint: (point) => { metricPoints.push(point); } },
	};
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

test("production HTTPS sessions set secure, HTTP-only, same-site cookies", async () => {
	const response = await app.request(
		"https://social.example/api/v1/auth/sign-up",
		{
			method: "POST",
			headers: { Accept: "application/json", "Content-Type": "application/json" },
			body: JSON.stringify({ name: "secure-user", email: "secure-user@x.test", password: "password123" }),
		},
		env as never,
	);
	const cookie = response.headers.get("set-cookie") ?? "";
	expect(response.status).toBe(201);
	expect(cookie).toContain("HttpOnly");
	expect(cookie).toContain("Secure");
	expect(cookie).toContain("SameSite=Lax");
	expect(cookie).toContain("Path=/");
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

test("follow changes invalidate profile cache and feed membership", async () => {
	const alice = await signUp("cache_alice");
	const bob = await signUp("cache_bob");
	await call("/posts", "POST", bob.cookie, { content: "A post from Bob" });

	const beforeFollow = await call(`/users/${bob.username}`, "GET", alice.cookie);
	expect(beforeFollow.data.user.followerCount).toBe(0);
	expect((await call("/posts?scope=feed", "GET", alice.cookie)).data.posts).toHaveLength(0);

	await call(`/users/${bob.username}/follow`, "PUT", alice.cookie);
	expect((await call(`/users/${bob.username}`, "GET", alice.cookie)).data.user.followerCount).toBe(1);
	expect((await call("/posts?scope=feed", "GET", alice.cookie)).data.posts).toHaveLength(1);

	await call(`/users/${bob.username}/follow`, "DELETE", alice.cookie);
	expect((await call(`/users/${bob.username}`, "GET", alice.cookie)).data.user.followerCount).toBe(0);
	expect((await call("/posts?scope=feed", "GET", alice.cookie)).data.posts).toHaveLength(0);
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


test("search documents and denormalized counters stay in sync", async () => {
  const a = await signUp("alice");
  const b = await signUp("bob");
  const created = await call("/posts", "POST", a.cookie, { content: "A searchable Cloudflare post", tags: ["Workers"] });
  expect(created.status).toBe(201);
  expect(created.data.post.likeCount).toBe(0);
  expect(created.data.post.commentCount).toBe(0);

  const postResults = await call("/posts?q=Cloudflare", "GET", b.cookie);
  expect(postResults.data.posts.map((post: any) => post.id)).toContain(created.data.post.id);
  const people = await call("/users?q=alice", "GET", b.cookie);
  expect(people.data.users.map((user: any) => user.username)).toContain(a.username);

  await call(`/users/${a.username}/follow`, "PUT", b.cookie);
  const profile = await call(`/users/${a.username}`, "GET", b.cookie);
  expect(profile.data.user.followerCount).toBe(1);
  expect(profile.data.user.postCount).toBe(1);

  await call(`/posts/${created.data.post.id}/like`, "PUT", b.cookie);
  const liked = await call(`/posts/${created.data.post.id}`, "GET", a.cookie);
  expect(liked.data.post.likeCount).toBe(1);
  await call(`/posts/${created.data.post.id}/like`, "DELETE", b.cookie);
  const unliked = await call(`/posts/${created.data.post.id}`, "GET", a.cookie);
  expect(unliked.data.post.likeCount).toBe(0);
});

test("counter repair SQL restores profile and post counters from source rows", async () => {
	const alice = await signUp("repair_alice");
	const bob = await signUp("repair_bob");
	const post = (await call("/posts", "POST", bob.cookie, { content: "counter source" })).data.post;
	await call(`/users/${bob.username}/follow`, "PUT", alice.cookie);
	await call(`/posts/${post.id}/like`, "PUT", alice.cookie);
	await call(`/posts/${post.id}/comments`, "POST", alice.cookie, { content: "count me" });

	await env.DB.prepare("UPDATE auth_users SET follower_count = 9, following_count = 8, post_count = 7").run();
	await env.DB.prepare("UPDATE posts SET like_count = 6, comment_count = 5").run();
	const repairSql = readFileSync(`${import.meta.dir}/../scripts/repair-counters.sql`, "utf8");
	env.DB.exec(repairSql);

	const profile = await call(`/users/${bob.username}`, "GET", alice.cookie);
	const repairedPost = await call(`/posts/${post.id}`, "GET", bob.cookie);
	expect(profile.data.user.followerCount).toBe(1);
	expect(profile.data.user.postCount).toBe(1);
	expect(repairedPost.data.post.likeCount).toBe(1);
	expect(repairedPost.data.post.commentCount).toBe(1);
});

test("admin analytics is restricted and returns aggregate activity", async () => {
  const admin = await signUp("admin");
  const normal = await signUp("normal");
  await call("/posts", "POST", normal.cookie, { content: "Analytics sample post" });

  expect((await call("/analytics/overview?days=7", "GET", normal.cookie)).status).toBe(403);
  await env.DB.prepare("UPDATE auth_users SET is_admin = 1 WHERE username = ?").bind(admin.username).run();

  const result = await call("/analytics/overview?days=7", "GET", admin.cookie);
  expect(result.status).toBe(200);
  expect(result.data.totals.newUsers).toBe(2);
  expect(result.data.totals.posts).toBe(1);
  expect(Array.isArray(result.data.daily)).toBe(true);
});

test("direct messages are private and update unread state", async () => {
  const sender = await signUp("sender");
  const recipient = await signUp("recipient");
  const outsider = await signUp("outsider");

  const started = await call(`/messages/with/${recipient.username}`, "POST", sender.cookie);
  expect(started.status).toBe(201);
  const id = started.data.conversation.id;

  const sent = await call(`/messages/${id}`, "POST", sender.cookie, { body: "Hello" });
  expect(sent.status).toBe(201);
  expect((await call(`/messages/${id}`, "GET", outsider.cookie)).status).toBe(404);

  const inbox = await call("/messages", "GET", recipient.cookie);
  expect(inbox.data.conversations[0].unreadCount).toBe(1);
  const history = await call(`/messages/${id}`, "GET", recipient.cookie);
  expect(history.data.messages[0].body).toBe("Hello");
  expect((await call("/messages", "GET", recipient.cookie)).data.conversations[0].unreadCount).toBe(0);
});

test("realtime endpoint rejects anonymous and unavailable-service requests safely", async () => {
  expect((await call("/realtime/posts/unknown", "GET", "", undefined, { Upgrade: "websocket" })).status).toBe(401);
  const user = await signUp("realtime");
  expect((await call("/realtime/posts/unknown", "GET", user.cookie, undefined, { Upgrade: "websocket" })).status).toBe(503);
});


test("queue consumer delivers notifications, activity events and feed fan-out idempotently", async () => {
  const follower = await signUp("queue_follower");
  const author = await signUp("queue_author");
  const actor = await env.DB.prepare("SELECT id FROM auth_users WHERE username = ?")
    .bind(follower.username).first() as { id: string } | null;
  const recipient = await env.DB.prepare("SELECT id FROM auth_users WHERE username = ?")
    .bind(author.username).first() as { id: string } | null;
  const post = (await call("/posts", "POST", author.cookie, { content: "queued fanout post" })).data.post;

  await env.DB.prepare("INSERT OR IGNORE INTO follows (follower_id, following_id, created_at) VALUES (?, ?, ?)")
    .bind(actor!.id, recipient!.id, new Date().toISOString()).run();

  const notificationId = crypto.randomUUID();
  const occurredAt = new Date().toISOString();
  const messages = [
    {
      body: {
        type: "notification",
        traceId: "trace-notification",
        payload: { id: notificationId, userId: recipient!.id, actorId: actor!.id, type: "follow", postId: null, createdAt: occurredAt },
      },
      acknowledged: false,
      ack() { this.acknowledged = true; },
      retry() { throw new Error("Unexpected retry"); },
    },
    {
      body: {
        type: "activity",
        payload: { id: crypto.randomUUID(), actorId: actor!.id, eventType: "test.queue", targetId: post.id, createdAt: occurredAt },
      },
      acknowledged: false,
      ack() { this.acknowledged = true; },
      retry() { throw new Error("Unexpected retry"); },
    },
    {
      body: {
        type: "feed.fanout",
        payload: { postId: post.id, authorId: recipient!.id, createdAt: post.createdAt },
      },
      acknowledged: false,
      ack() { this.acknowledged = true; },
      retry() { throw new Error("Unexpected retry"); },
    },
  ];
  await queue({ queue: "social-web-jobs", messages } as never, env as never);
  expect(messages.every((message) => message.acknowledged)).toBe(true);
  const queueMetrics = () => metricPoints.filter((point) => point.blobs?.[0] === "social-web-jobs");
  expect(queueMetrics()).toHaveLength(3);
  expect(queueMetrics()[0]?.blobs).toEqual(["social-web-jobs", "notification", "success"]);
  expect(queueMetrics()[0]?.indexes).toEqual(["trace-notification"]);

  await queue({ queue: "social-web-jobs", messages } as never, env as never);
  expect((await call("/notifications", "GET", author.cookie)).data.notifications.filter((n: any) => n.id === notificationId)).toHaveLength(1);
  expect((await call("/posts?scope=feed", "GET", follower.cookie)).data.posts.map((item: any) => item.id)).toContain(post.id);
  const activities = await env.DB.prepare("SELECT COUNT(*) AS count FROM activity_events WHERE event_type = 'test.queue'")
    .first() as { count: number } | null;
  expect(activities?.count).toBe(1);
});

test("request IDs propagate into queued jobs", async () => {
  const user = await signUp("trace_user");
  const jobs: any[] = [];
  env.APP_QUEUE = { send: async (job: any) => { jobs.push(job); } };
  const response = await call("/posts", "POST", user.cookie, { content: "trace this post" });
  const requestId = response.headers.get("x-request-id");

  expect(requestId).toBeTruthy();
  expect(jobs).toHaveLength(2);
  expect(jobs.every((job) => job.traceId === requestId)).toBe(true);
});

test("failed queue jobs emit failure metrics and retain their trace ID", async () => {
  let retried = false;
  const occurredAt = new Date().toISOString();
  const message = {
    body: {
      type: "notification",
      traceId: "trace-failed",
      payload: { id: crypto.randomUUID(), userId: "missing", actorId: "actor", type: "invalid", postId: null, createdAt: occurredAt },
    },
    ack() { throw new Error("Failed job must not be acknowledged"); },
    retry() { retried = true; },
  };

  await queue({ queue: "social-web-jobs", messages: [message] } as never, env as never);
  expect(retried).toBe(true);
  expect(metricPoints.at(-1)?.blobs).toEqual(["social-web-jobs", "notification", "failure"]);
  expect(metricPoints.at(-1)?.indexes).toEqual(["trace-failed"]);
});

test("profile cache never bypasses profile hiding", async () => {
  const viewer = await signUp("cache_viewer");
  const owner = await signUp("cache_owner");
  expect((await call(`/users/${owner.username}`, "GET", viewer.cookie)).status).toBe(200);
  await env.DB.prepare("UPDATE auth_users SET profile_hidden = 1 WHERE username = ?").bind(owner.username).run();
  expect((await call(`/users/${owner.username}`, "GET", viewer.cookie)).status).toBe(404);
});


test("media queue creates a private server-side WebP thumbnail and skips GIF conversion", async () => {
  const owner = await signUp("media_worker");
  const ownerRow = await env.DB.prepare("SELECT id FROM auth_users WHERE username = ?")
    .bind(owner.username).first() as { id: string } | null;
  const mediaId = crypto.randomUUID();
  const objectKey = owner.username + "/original.webp";
  await env.MEDIA.put(objectKey, new Uint8Array([1, 2, 3, 4]));
  await env.DB.prepare(
    "INSERT INTO media (id, user_id, object_key, content_type, created_at) VALUES (?, ?, ?, ?, ?)",
  ).bind(mediaId, ownerRow!.id, objectKey, "image/webp", new Date().toISOString()).run();

  const outputBytes = new Uint8Array([9, 8, 7, 6]);
  env.IMAGES = {
    input: (_source: Uint8Array) => {
      const pipeline = {
        transform: (_options: unknown) => pipeline,
        output: async (_options: unknown) => ({
          response: () => new Response(outputBytes, { headers: { "Content-Type": "image/webp" } }),
        }),
      };
      return pipeline;
    },
  };

  const gifId = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO media (id, user_id, object_key, content_type, created_at) VALUES (?, ?, ?, ?, ?)",
  ).bind(gifId, ownerRow!.id, owner.username + "/animation.gif", "image/gif", new Date().toISOString()).run();

  const messages = [mediaId, gifId].map((id) => ({
    body: { type: "media.process", payload: { mediaId: id } },
    acknowledged: false,
    ack() { this.acknowledged = true; },
    retry() { throw new Error("Unexpected media retry"); },
  }));
  await queue({ queue: "social-web-jobs", messages } as never, env as never);
  expect(messages.every((message) => message.acknowledged)).toBe(true);
  const row = await env.DB.prepare(
    "SELECT thumbnail_key, thumbnail_content_type, thumbnail_status FROM media WHERE id = ?",
  ).bind(mediaId).first() as { thumbnail_key: string; thumbnail_content_type: string; thumbnail_status: string };
  expect(row.thumbnail_status).toBe("ready");
  expect(row.thumbnail_content_type).toBe("image/webp");
  expect((await env.MEDIA.get(row.thumbnail_key))?.body).toEqual(outputBytes);


  const gifRow = await env.DB.prepare(
    "SELECT thumbnail_status, thumbnail_key FROM media WHERE id = ?",
  ).bind(gifId).first() as { thumbnail_status: string; thumbnail_key: string | null };
  expect(gifRow.thumbnail_status).toBe("skipped");
  expect(gifRow.thumbnail_key).toBeNull();
});


test("suggestions return an explicit reason and paginate in ranked order", async () => {
  const viewer = await signUp("recommend_viewer");
  const common = await signUp("recommend_common");
  const candidates = [];
  for (let i = 0; i < 6; i += 1) candidates.push(await signUp("recommend_" + i));

  const viewerRow = await env.DB.prepare("SELECT id FROM auth_users WHERE username = ?")
    .bind(viewer.username).first() as { id: string } | null;
  const commonRow = await env.DB.prepare("SELECT id FROM auth_users WHERE username = ?")
    .bind(common.username).first() as { id: string } | null;

  await env.DB.prepare("INSERT INTO follows (follower_id, following_id, created_at) VALUES (?, ?, ?)")
    .bind(viewerRow!.id, commonRow!.id, new Date().toISOString()).run();

  for (const candidate of candidates) {
    const candidateRow = await env.DB.prepare("SELECT id FROM auth_users WHERE username = ?")
      .bind(candidate.username).first() as { id: string } | null;
    await env.DB.prepare("INSERT INTO follows (follower_id, following_id, created_at) VALUES (?, ?, ?)")
      .bind(commonRow!.id, candidateRow!.id, new Date().toISOString()).run();
  }

  const first = await call("/users/suggestions?offset=0", "GET", viewer.cookie);
  expect(first.status).toBe(200);
  expect(first.data.users).toHaveLength(5);
  expect(first.data.nextOffset).toBe(5);
  expect(first.data.users[0].recommendationReason).toEqual({ type: "mutual_followers", count: 1 });

  const second = await call("/users/suggestions?offset=5", "GET", viewer.cookie);
  expect(second.data.users).toHaveLength(1);
  expect(second.data.nextOffset).toBeNull();
});


test("query-performance indexes cover media order, expiry cleanup and analytics scans", async () => {
  const { results } = await env.DB.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'index' AND name IN (?, ?, ?, ?, ?, ?, ?)",
  ).bind(
    "idx_media_post_position",
    "idx_sessions_expires",
    "idx_rate_limits_window",
    "idx_auth_users_created",
    "idx_follows_created",
    "idx_post_likes_created",
    "idx_comments_created",
  ).all() as { results: Array<{ name: string }> };

  expect(results.map((row) => row.name).sort()).toEqual([
    "idx_auth_users_created",
    "idx_comments_created",
    "idx_follows_created",
    "idx_media_post_position",
    "idx_post_likes_created",
    "idx_rate_limits_window",
    "idx_sessions_expires",
  ]);
});
