-- Cover high-frequency ordering, expiry cleanup and analytics range scans.
CREATE INDEX idx_media_post_position ON media(post_id, position, id);
CREATE INDEX idx_sessions_expires ON sessions(expires_at);
CREATE INDEX idx_rate_limits_window ON rate_limits(window_start);
CREATE INDEX idx_auth_users_created ON auth_users(created_at);
CREATE INDEX idx_follows_created ON follows(created_at);
CREATE INDEX idx_post_likes_created ON post_likes(created_at);
CREATE INDEX idx_comments_created ON comments(created_at);
