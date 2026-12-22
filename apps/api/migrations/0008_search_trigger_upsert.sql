-- Keep the denormalized document table up to date without REPLACE semantics.
DROP TRIGGER IF EXISTS trg_search_posts_update;
CREATE TRIGGER trg_search_posts_update AFTER UPDATE OF content, tags, author_id ON posts BEGIN
  INSERT INTO search_documents(target_type, target_id, owner_id, title, body, tags, updated_at)
  VALUES ('post', new.id, new.author_id, '', lower(new.content), lower(new.tags), new.created_at)
  ON CONFLICT(target_type, target_id) DO UPDATE SET
    owner_id = excluded.owner_id,
    title = excluded.title,
    body = excluded.body,
    tags = excluded.tags,
    updated_at = excluded.updated_at;
END;
