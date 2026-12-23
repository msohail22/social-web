ALTER TABLE auth_users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0;
ALTER TABLE auth_users ADD COLUMN notify_likes INTEGER NOT NULL DEFAULT 1;
ALTER TABLE auth_users ADD COLUMN notify_comments INTEGER NOT NULL DEFAULT 1;
ALTER TABLE auth_users ADD COLUMN notify_follows INTEGER NOT NULL DEFAULT 1;
ALTER TABLE posts ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;

CREATE TABLE notifications (
	id TEXT PRIMARY KEY,
	user_id TEXT NOT NULL REFERENCES auth_users (id) ON DELETE CASCADE,
	actor_id TEXT NOT NULL REFERENCES auth_users (id) ON DELETE CASCADE,
	type TEXT NOT NULL CHECK (type IN ('like', 'comment', 'follow')),
	post_id TEXT REFERENCES posts (id) ON DELETE CASCADE,
	created_at TEXT NOT NULL,
	read_at TEXT
);
CREATE INDEX idx_notifications_user ON notifications (user_id, created_at DESC);
-- Liking or following again must not notify twice.
CREATE UNIQUE INDEX idx_notifications_once ON notifications (user_id, actor_id, type, ifnull(post_id, ''))
	WHERE type <> 'comment';

CREATE TABLE bookmarks (
	user_id TEXT NOT NULL REFERENCES auth_users (id) ON DELETE CASCADE,
	post_id TEXT NOT NULL REFERENCES posts (id) ON DELETE CASCADE,
	created_at TEXT NOT NULL,
	PRIMARY KEY (user_id, post_id)
);

CREATE TABLE blocks (
	user_id TEXT NOT NULL REFERENCES auth_users (id) ON DELETE CASCADE,
	target_id TEXT NOT NULL REFERENCES auth_users (id) ON DELETE CASCADE,
	PRIMARY KEY (user_id, target_id)
);
CREATE INDEX idx_blocks_target ON blocks (target_id);

CREATE TABLE mutes (
	user_id TEXT NOT NULL REFERENCES auth_users (id) ON DELETE CASCADE,
	target_id TEXT NOT NULL REFERENCES auth_users (id) ON DELETE CASCADE,
	PRIMARY KEY (user_id, target_id)
);

CREATE TABLE reports (
	id TEXT PRIMARY KEY,
	-- NULL means the automatic content check raised it.
	reporter_id TEXT REFERENCES auth_users (id) ON DELETE CASCADE,
	post_id TEXT NOT NULL REFERENCES posts (id) ON DELETE CASCADE,
	reason TEXT NOT NULL,
	status TEXT NOT NULL DEFAULT 'open',
	created_at TEXT NOT NULL,
	UNIQUE (reporter_id, post_id)
);

CREATE TABLE rate_limits (
	key TEXT PRIMARY KEY,
	window_start INTEGER NOT NULL,
	count INTEGER NOT NULL
);
