import type { AuthUser } from "./auth";

export type Bindings = {
	DB: D1Database;
	/** Comma-separated origins allowed to call the API from another origin. */
	ALLOWED_ORIGINS?: string;
};

export type AppEnv = {
	Bindings: Bindings;
	Variables: {
		user: AuthUser | null;
	};
};
