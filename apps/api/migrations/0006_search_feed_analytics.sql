-- Search index, feed fan-out inbox, analytics events and denormalized counters.
ALTER TABLE auth_users ADD COLUMN follower_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE auth_users ADD COLUMN following_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE auth_users ADD COLUMN post_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE posts ADD COLUMN like_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE posts ADD COLUMN comment_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE post_likes ADD COLUMN created_at TEXT NOT NULL DEFAULT '1970-01-01T00:00:00.000Z';

UPDATE auth_users
SET follower_count = (SELECT COUNT(*) FROM follows WHERE follows.following_id = auth_users.id),
    following_count = (SELECT COUNT(*) FROM follows WHERE follows.follower_id = auth_users.id),
    post_count = (SELECT COUNT(*) FROM posts WHERE posts.author_id = auth_users.id);

UPDATE posts
SET like_count = (SELECT COUNT(*) FROM post_likes WHERE post_likes.post_id = posts.id),
    comment_count = (SELECT COUNT(*) FROM comments WHERE comments.post_id = posts.id AND comments.hidden = 0);

UPDATE post_likes
SET created_at = COALESCE((SELECT created_at FROM posts WHERE posts.id = post_likes.post_id), created_at);

CREATE TABLE feed_inbox (
  user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, post_id)
);
CREATE INDEX idx_feed_inbox_recent ON feed_inbox(user_id, created_at DESC, post_id DESC);

INSERT OR IGNORE INTO feed_inbox(user_id, post_id, created_at)
SELECT author_id, id, created_at FROM posts WHERE hidden = 0;
INSERT OR IGNORE INTO feed_inbox(user_id, post_id, created_at)
SELECT follows.follower_id, posts.id, posts.created_at
FROM follows JOIN posts ON posts.author_id = follows.following_id
WHERE posts.hidden = 0;

CREATE TABLE search_documents (
  target_type TEXT NOT NULL CHECK (target_type IN ('user', 'post')),
  target_id TEXT NOT NULL,
  owner_id TEXT,
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (target_type, target_id)
);
CREATE INDEX idx_search_type_updated ON search_documents(target_type, updated_at DESC, target_id);
CREATE INDEX idx_search_owner ON search_documents(target_type, owner_id);

INSERT OR REPLACE INTO search_documents(target_type, target_id, owner_id, title, body, tags, updated_at)
SELECT 'user', id, id, name, lower(name || ' ' || username || ' ' || bio), '', created_at
FROM auth_users WHERE profile_hidden = 0;

INSERT OR REPLACE INTO search_documents(target_type, target_id, owner_id, title, body, tags, updated_at)
SELECT 'post', id, author_id, '', lower(content), lower(tags), created_at
FROM posts WHERE hidden = 0;

CREATE TRIGGER trg_search_posts_insert AFTER INSERT ON posts BEGIN
  INSERT OR REPLACE INTO search_documents(target_type, target_id, owner_id, title, body, tags, updated_at)
  VALUES ('post', new.id, new.author_id, '', lower(new.content), lower(new.tags), new.created_at);
END;
CREATE TRIGGER trg_search_posts_update AFTER UPDATE OF content, tags, author_id ON posts BEGIN
  INSERT OR REPLACE INTO search_documents(target_type, target_id, owner_id, title, body, tags, updated_at)
  VALUES ('post', new.id, new.author_id, '', lower(new.content), lower(new.tags), new.created_at);
END;
CREATE TRIGGER trg_search_posts_delete AFTER DELETE ON posts BEGIN
  DELETE FROM search_documents WHERE target_type = 'post' AND target_id = old.id;
END;
CREATE TRIGGER trg_search_users_insert AFTER INSERT ON auth_users BEGIN
  INSERT OR REPLACE INTO search_documents(target_type, target_id, owner_id, title, body, tags, updated_at)
  VALUES ('user', new.id, new.id, new.name, lower(new.name || ' ' || new.username || ' ' || new.bio), '', new.created_at);
END;
CREATE TRIGGER trg_search_users_update AFTER UPDATE OF name, username, bio, profile_hidden ON auth_users BEGIN
  DELETE FROM search_documents WHERE target_type = 'user' AND target_id = new.id;
  INSERT INTO search_documents(target_type, target_id, owner_id, title, body, tags, updated_at)
  SELECT 'user', new.id, new.id, new.name, lower(new.name || ' ' || new.username || ' ' || new.bio), '', new.created_at
  WHERE new.profile_hidden = 0;
END;
CREATE TRIGGER trg_search_users_delete AFTER DELETE ON auth_users BEGIN
  DELETE FROM search_documents WHERE target_type = 'user' AND target_id = old.id;
END;

CREATE TRIGGER trg_follow_counts_insert AFTER INSERT ON follows BEGIN
  UPDATE auth_users SET follower_count = follower_count + 1 WHERE id = new.following_id;
  UPDATE auth_users SET following_count = following_count + 1 WHERE id = new.follower_id;
END;
CREATE TRIGGER trg_follow_counts_delete AFTER DELETE ON follows BEGIN
  UPDATE auth_users SET follower_count = MAX(0, follower_count - 1) WHERE id = old.following_id;
  UPDATE auth_users SET following_count = MAX(0, following_count - 1) WHERE id = old.follower_id;
END;
CREATE TRIGGER trg_post_counts_insert AFTER INSERT ON posts BEGIN
  UPDATE auth_users SET post_count = post_count + 1 WHERE id = new.author_id;
END;
CREATE TRIGGER trg_post_counts_delete AFTER DELETE ON posts BEGIN
  UPDATE auth_users SET post_count = MAX(0, post_count - 1) WHERE id = old.author_id;
END;
CREATE TRIGGER trg_post_author_changed AFTER UPDATE OF author_id ON posts WHEN new.author_id <> old.author_id BEGIN
  UPDATE auth_users SET post_count = MAX(0, post_count - 1) WHERE id = old.author_id;
  UPDATE auth_users SET post_count = post_count + 1 WHERE id = new.author_id;
END;
CREATE TRIGGER trg_like_count_insert AFTER INSERT ON post_likes BEGIN
  UPDATE posts SET like_count = like_count + 1 WHERE id = new.post_id;
END;
CREATE TRIGGER trg_like_count_delete AFTER DELETE ON post_likes BEGIN
  UPDATE posts SET like_count = MAX(0, like_count - 1) WHERE id = old.post_id;
END;
CREATE TRIGGER trg_comment_count_insert AFTER INSERT ON comments WHEN new.hidden = 0 BEGIN
  UPDATE posts SET comment_count = comment_count + 1 WHERE id = new.post_id;
END;
CREATE TRIGGER trg_comment_count_delete AFTER DELETE ON comments WHEN old.hidden = 0 BEGIN
  UPDATE posts SET comment_count = MAX(0, comment_count - 1) WHERE id = old.post_id;
END;
CREATE TRIGGER trg_comment_count_hidden AFTER UPDATE OF hidden ON comments WHEN new.hidden <> old.hidden BEGIN
  UPDATE posts SET comment_count = MAX(0, comment_count + CASE WHEN new.hidden = 1 THEN -1 ELSE 1 END) WHERE id = new.post_id;
END;

CREATE TABLE activity_events (
  id TEXT PRIMARY KEY,
  actor_id TEXT REFERENCES auth_users(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,
  target_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_activity_events_created ON activity_events(created_at DESC);
CREATE INDEX idx_activity_events_actor ON activity_events(actor_id, created_at DESC);

CREATE INDEX idx_messages_sender_created ON messages(sender_id, created_at DESC);
CREATE INDEX idx_media_created_post ON media(post_id, created_at);
CREATE INDEX idx_reports_status_created ON reports(status, created_at DESC);
