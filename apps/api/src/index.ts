import { Hono } from "hono";
import { cors } from "hono/cors";
import { attachAuthUser } from "./middleware";
import { isAllowedOrigin, rejectForeignOrigin } from "./middleware/origin";
import { authRoutes } from "./routes/auth/auth.routes";
import { API_BASE_PATH, authPath } from "./routes/paths";
import { rateLimit } from "./middleware/rate-limit";
import { mediaRoutes } from "./routes/media";
import { moderationRoutes } from "./routes/moderation";
import { notificationRoutes } from "./routes/notifications";
import { postRoutes } from "./routes/posts";
import { userRoutes } from "./routes/users";
import type { AppEnv } from "./types/bindings";

export const app = new Hono<AppEnv>();

app.use(
	"*",
	cors({
		origin: (origin, c) => (isAllowedOrigin(origin, c.req.url, c.env.ALLOWED_ORIGINS) ? origin : null),
		allowHeaders: ["Content-Type"],
		allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
		credentials: true,
	}),
);

app.use("*", rejectForeignOrigin);
app.use("*", attachAuthUser);
app.use("*", rateLimit);

app.get("/", (c) => c.redirect(authPath("/sign-in")));
app.get(`${API_BASE_PATH}/health`, (c) => c.json({ ok: true }));
app.get(`${API_BASE_PATH}/message`, (c) => c.text("Social Web API"));

app.route(authPath(), authRoutes);
app.route(`${API_BASE_PATH}/posts`, postRoutes);
app.route(`${API_BASE_PATH}/users`, userRoutes);
app.route(`${API_BASE_PATH}/notifications`, notificationRoutes);
app.route(`${API_BASE_PATH}/moderation`, moderationRoutes);
app.route(`${API_BASE_PATH}/media`, mediaRoutes);

app.get("/message", (c) => c.redirect(`${API_BASE_PATH}/message`));
app.get("/auth/*", (c) => c.redirect(`${API_BASE_PATH}${c.req.path}`));
app.get("/signup", (c) => c.redirect(authPath("/sign-up")));
app.get("/login", (c) => c.redirect(authPath("/sign-in")));
app.get("/logout", (c) => c.redirect(authPath("/logout")));

app.notFound((c) => c.json({ error: "Not found" }, 404));

export default app;
