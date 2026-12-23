CREATE TABLE media (
	id TEXT PRIMARY KEY,
	user_id TEXT NOT NULL REFERENCES auth_users (id) ON DELETE CASCADE,
	post_id TEXT REFERENCES posts (id) ON DELETE CASCADE,
	object_key TEXT NOT NULL,
	content_type TEXT NOT NULL,
	position INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL
);
CREATE INDEX idx_media_post ON media (post_id, position);
