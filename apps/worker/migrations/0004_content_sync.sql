-- Tracks which files from external curriculum sources have been converted.
-- One row per source file; `processed_at` is set after a successful insert.
CREATE TABLE IF NOT EXISTS content_sync_files (
  source_id    TEXT NOT NULL,
  group_id     TEXT NOT NULL,
  path         TEXT NOT NULL,
  sha          TEXT,
  kind         TEXT NOT NULL,
  processed_at TEXT,
  PRIMARY KEY (source_id, path)
);

-- Append-only changelog for continuous content additions.
CREATE TABLE IF NOT EXISTS content_sync_runs (
  id         TEXT PRIMARY KEY,
  kind       TEXT NOT NULL,
  summary    TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_content_sync_pending
  ON content_sync_files (source_id, processed_at);
