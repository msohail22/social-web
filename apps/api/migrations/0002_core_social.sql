ALTER TABLE auth_users ADD COLUMN username TEXT;
ALTER TABLE auth_users ADD COLUMN bio TEXT NOT NULL DEFAULT '';
UPDATE auth_users SET username = 'user_' || substr(replace(id, '-', ''), 1, 12) WHERE username IS NULL;
CREATE UNIQUE INDEX idx_auth_users_username ON auth_users (username);
DROP INDEX IF EXISTS idx_auth_users_email;

CREATE TABLE sessions (
	token_hash TEXT PRIMARY KEY,
	user_id TEXT NOT NULL REFERENCES auth_users (id) ON DELETE CASCADE,
	expires_at TEXT NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions (user_id);

CREATE TABLE follows (
	follower_id TEXT NOT NULL REFERENCES auth_users (id) ON DELETE CASCADE,
	following_id TEXT NOT NULL REFERENCES auth_users (id) ON DELETE CASCADE,
	created_at TEXT NOT NULL,
	PRIMARY KEY (follower_id, following_id),
	CHECK (follower_id <> following_id)
);
CREATE INDEX idx_follows_following ON follows (following_id, follower_id);

CREATE TABLE posts (
	id TEXT PRIMARY KEY,
	author_id TEXT NOT NULL REFERENCES auth_users (id) ON DELETE CASCADE,
	content TEXT NOT NULL,
	tags TEXT NOT NULL DEFAULT '[]',
	created_at TEXT NOT NULL
);
CREATE INDEX idx_posts_recent ON posts (created_at DESC, id DESC);
CREATE INDEX idx_posts_author ON posts (author_id, created_at DESC, id DESC);

CREATE TABLE post_likes (
	post_id TEXT NOT NULL REFERENCES posts (id) ON DELETE CASCADE,
	user_id TEXT NOT NULL REFERENCES auth_users (id) ON DELETE CASCADE,
	PRIMARY KEY (post_id, user_id)
);

CREATE TABLE comments (
	id TEXT PRIMARY KEY,
	post_id TEXT NOT NULL REFERENCES posts (id) ON DELETE CASCADE,
	author_id TEXT NOT NULL REFERENCES auth_users (id) ON DELETE CASCADE,
	content TEXT NOT NULL,
	created_at TEXT NOT NULL
);
CREATE INDEX idx_comments_post ON comments (post_id, created_at, id);
