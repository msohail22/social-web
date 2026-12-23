-- Track asynchronous server-side thumbnail processing.
ALTER TABLE media ADD COLUMN thumbnail_status TEXT NOT NULL DEFAULT 'pending'
  CHECK (thumbnail_status IN ('pending', 'processing', 'ready', 'skipped', 'failed'));
ALTER TABLE media ADD COLUMN thumbnail_error TEXT;

UPDATE media SET thumbnail_status = 'ready' WHERE thumbnail_key IS NOT NULL;
CREATE INDEX idx_media_thumbnail_status ON media(thumbnail_status, created_at);
