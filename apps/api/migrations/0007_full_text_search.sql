-- Full-text search index maintained automatically from search_documents.
CREATE VIRTUAL TABLE search_documents_fts USING fts5(
  target_type UNINDEXED,
  target_id UNINDEXED,
  title,
  body,
  tags,
  tokenize = 'unicode61'
);

INSERT INTO search_documents_fts(rowid, target_type, target_id, title, body, tags)
SELECT rowid, target_type, target_id, title, body, tags FROM search_documents;

CREATE TRIGGER trg_search_fts_insert AFTER INSERT ON search_documents BEGIN
  DELETE FROM search_documents_fts
    WHERE target_type = new.target_type AND target_id = new.target_id;
  INSERT INTO search_documents_fts(rowid, target_type, target_id, title, body, tags)
    VALUES (new.rowid, new.target_type, new.target_id, new.title, new.body, new.tags);
END;

CREATE TRIGGER trg_search_fts_update AFTER UPDATE ON search_documents BEGIN
  DELETE FROM search_documents_fts
    WHERE target_type = old.target_type AND target_id = old.target_id;
  INSERT INTO search_documents_fts(rowid, target_type, target_id, title, body, tags)
    VALUES (new.rowid, new.target_type, new.target_id, new.title, new.body, new.tags);
END;

CREATE TRIGGER trg_search_fts_delete AFTER DELETE ON search_documents BEGIN
  DELETE FROM search_documents_fts
    WHERE target_type = old.target_type AND target_id = old.target_id;
END;
