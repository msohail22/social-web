import { Database } from "bun:sqlite";
import { beforeEach, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import app from "../src/index";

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

let env: { DB: unknown };
beforeEach(() => {
	env = { DB: createDb() };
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
