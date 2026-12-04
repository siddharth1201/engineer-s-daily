-- Engineer Daily — initial D1 schema
--
-- Content tables are seeded from `content/` (Git-backed).
-- Runtime tables are written by ingestion, curation, and the API.
--
-- Apply locally:  npm run db:migrate:local
-- Apply remotely: npm run db:migrate:remote

PRAGMA foreign_keys = ON;

-- ── Content: source registry ───────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS sources (
  id                     TEXT PRIMARY KEY,
  name                   TEXT NOT NULL,
  homepage               TEXT NOT NULL,
  feed_url               TEXT,
  adapter                TEXT NOT NULL,
  tier                   INTEGER NOT NULL DEFAULT 2,
  category               TEXT NOT NULL DEFAULT 'ai',
  domains_json           TEXT NOT NULL DEFAULT '[]',
  official               INTEGER NOT NULL DEFAULT 0,
  active                 INTEGER NOT NULL DEFAULT 1,
  reputation             REAL NOT NULL DEFAULT 0.7,
  fetch_interval_minutes INTEGER NOT NULL DEFAULT 60,
  company_slug           TEXT,
  region                 TEXT NOT NULL DEFAULT 'global',
  headers_json           TEXT,
  etag                   TEXT,
  last_modified          TEXT,
  last_fetched_at        TEXT,
  last_success_at        TEXT,
  last_error             TEXT,
  error_count            INTEGER NOT NULL DEFAULT 0,
  created_at             TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at             TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_sources_due
  ON sources (active, category, last_fetched_at);
CREATE INDEX IF NOT EXISTS idx_sources_company
  ON sources (company_slug);

-- ── Content: companies, concepts, questions ────────────────────────────────

CREATE TABLE IF NOT EXISTS companies (
  id                    TEXT PRIMARY KEY,
  name                  TEXT NOT NULL,
  logo                  TEXT,
  tagline               TEXT NOT NULL,
  interesting_fact      TEXT NOT NULL,
  founded               INTEGER,
  founders_json         TEXT NOT NULL DEFAULT '[]',
  hq_city               TEXT,
  hq_country            TEXT,
  regions_json          TEXT NOT NULL DEFAULT '["global"]',
  sectors_json          TEXT NOT NULL DEFAULT '[]',
  business_model        TEXT NOT NULL DEFAULT '',
  tech_stack_json       TEXT NOT NULL DEFAULT '[]',
  engineering_blog_url  TEXT,
  open_source_projects_json TEXT NOT NULL DEFAULT '[]',
  impact_summary        TEXT,
  sources_json          TEXT NOT NULL DEFAULT '[]',
  last_reviewed_at      TEXT,
  status                TEXT NOT NULL DEFAULT 'published',
  created_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS concepts (
  id                    TEXT PRIMARY KEY,
  name                  TEXT NOT NULL,
  category              TEXT NOT NULL,
  simple_explanation    TEXT NOT NULL,
  advanced_explanation  TEXT NOT NULL,
  real_world_usage_json TEXT NOT NULL DEFAULT '[]',
  interview_questions_json TEXT NOT NULL DEFAULT '[]',
  common_mistakes_json  TEXT NOT NULL DEFAULT '[]',
  related_concepts_json TEXT NOT NULL DEFAULT '[]',
  companies_using_json  TEXT NOT NULL DEFAULT '[]',
  resources_json        TEXT NOT NULL DEFAULT '[]',
  lesson_ids_json       TEXT NOT NULL DEFAULT '[]',
  last_reviewed_at      TEXT,
  status                TEXT NOT NULL DEFAULT 'published'
);

CREATE TABLE IF NOT EXISTS questions (
  id                TEXT PRIMARY KEY,
  question          TEXT NOT NULL,
  type              TEXT NOT NULL,
  difficulty        TEXT NOT NULL,
  hint              TEXT NOT NULL DEFAULT '',
  rubric            TEXT,
  company_tags_json TEXT NOT NULL DEFAULT '[]',
  concept_tags_json TEXT NOT NULL DEFAULT '[]',
  last_reviewed_at  TEXT,
  status            TEXT NOT NULL DEFAULT 'published'
);

-- ── Content: curriculum ────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS paths (
  id               TEXT PRIMARY KEY,
  slug             TEXT NOT NULL UNIQUE,
  title            TEXT NOT NULL,
  audience         TEXT NOT NULL,
  description      TEXT NOT NULL,
  level            TEXT NOT NULL DEFAULT 'intermediate',
  estimated_hours  REAL NOT NULL DEFAULT 6,
  status           TEXT NOT NULL DEFAULT 'draft',
  last_reviewed_at TEXT
);

CREATE TABLE IF NOT EXISTS lessons (
  id                TEXT PRIMARY KEY,
  slug              TEXT NOT NULL UNIQUE,
  title             TEXT NOT NULL,
  path_id           TEXT NOT NULL REFERENCES paths(id),
  level             TEXT NOT NULL DEFAULT 'intermediate',
  estimated_minutes INTEGER NOT NULL DEFAULT 20,
  body_md           TEXT NOT NULL,
  objectives_json   TEXT NOT NULL DEFAULT '[]',
  concepts_json     TEXT NOT NULL DEFAULT '[]',
  prerequisites_json TEXT NOT NULL DEFAULT '[]',
  sources_json      TEXT NOT NULL DEFAULT '[]',
  reviewed_by       TEXT,
  last_reviewed_at  TEXT,
  status            TEXT NOT NULL DEFAULT 'draft',
  version           INTEGER NOT NULL DEFAULT 1,
  tags_json         TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS path_items (
  path_id   TEXT NOT NULL REFERENCES paths(id) ON DELETE CASCADE,
  lesson_id TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  position  INTEGER NOT NULL,
  optional  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (path_id, position)
);

CREATE TABLE IF NOT EXISTS lesson_concepts (
  lesson_id  TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  concept_id TEXT NOT NULL REFERENCES concepts(id) ON DELETE CASCADE,
  PRIMARY KEY (lesson_id, concept_id)
);

CREATE TABLE IF NOT EXISTS concept_relations (
  from_id TEXT NOT NULL REFERENCES concepts(id) ON DELETE CASCADE,
  to_id   TEXT NOT NULL REFERENCES concepts(id) ON DELETE CASCADE,
  PRIMARY KEY (from_id, to_id)
);

CREATE TABLE IF NOT EXISTS company_relations (
  from_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  to_id   TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  PRIMARY KEY (from_id, to_id)
);

-- ── Runtime: news articles ─────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS articles (
  id                TEXT PRIMARY KEY,
  canonical_url     TEXT NOT NULL,
  url_hash          TEXT NOT NULL,
  title             TEXT NOT NULL,
  author            TEXT,
  source_id         TEXT NOT NULL REFERENCES sources(id),
  published_at      TEXT NOT NULL,
  fetched_at        TEXT NOT NULL,
  summary           TEXT NOT NULL DEFAULT '',
  content_hash      TEXT,
  language          TEXT NOT NULL DEFAULT 'en',
  word_count        INTEGER NOT NULL DEFAULT 0,
  read_time_minutes INTEGER NOT NULL DEFAULT 1,
  image_url         TEXT,
  category          TEXT NOT NULL DEFAULT 'ai',
  domains_json      TEXT NOT NULL DEFAULT '[]',
  content_types_json TEXT NOT NULL DEFAULT '[]',
  modalities_json   TEXT NOT NULL DEFAULT '[]',
  impact            TEXT NOT NULL DEFAULT 'notable',
  lifecycle         TEXT,
  audience_json     TEXT NOT NULL DEFAULT '[]',
  entities_json     TEXT NOT NULL DEFAULT '[]',
  cluster_id        TEXT,
  impact_score      REAL NOT NULL DEFAULT 0,
  why_it_matters    TEXT,
  key_takeaways_json TEXT NOT NULL DEFAULT '[]',
  embedding_id      TEXT,
  status            TEXT NOT NULL DEFAULT 'new',
  review_status     TEXT NOT NULL DEFAULT 'pending',
  ai_job_id         TEXT,
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_articles_url_hash
  ON articles (url_hash);
CREATE INDEX IF NOT EXISTS idx_articles_published
  ON articles (published_at DESC);
CREATE INDEX IF NOT EXISTS idx_articles_source
  ON articles (source_id, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_articles_cluster
  ON articles (cluster_id);
CREATE INDEX IF NOT EXISTS idx_articles_impact
  ON articles (impact_score DESC);
CREATE INDEX IF NOT EXISTS idx_articles_status
  ON articles (status, category);

CREATE TABLE IF NOT EXISTS article_tags (
  article_id TEXT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  tag        TEXT NOT NULL,
  PRIMARY KEY (article_id, tag)
);

CREATE TABLE IF NOT EXISTS news_clusters (
  id                 TEXT PRIMARY KEY,
  title              TEXT NOT NULL,
  primary_article_id TEXT REFERENCES articles(id),
  first_seen_at      TEXT NOT NULL,
  last_seen_at       TEXT NOT NULL,
  item_count         INTEGER NOT NULL DEFAULT 1,
  domains_json       TEXT NOT NULL DEFAULT '[]',
  impact             TEXT NOT NULL DEFAULT 'notable',
  summary            TEXT
);

CREATE TABLE IF NOT EXISTS news_cluster_items (
  cluster_id TEXT NOT NULL REFERENCES news_clusters(id) ON DELETE CASCADE,
  article_id TEXT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  PRIMARY KEY (cluster_id, article_id)
);

CREATE TABLE IF NOT EXISTS news_entities (
  id             TEXT PRIMARY KEY,
  kind           TEXT NOT NULL,
  name           TEXT NOT NULL,
  canonical_name TEXT NOT NULL,
  aliases_json   TEXT NOT NULL DEFAULT '[]',
  company_slug   TEXT,
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS news_item_entities (
  article_id TEXT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  entity_id  TEXT NOT NULL REFERENCES news_entities(id) ON DELETE CASCADE,
  confidence REAL NOT NULL DEFAULT 1,
  PRIMARY KEY (article_id, entity_id)
);

-- ── Runtime: daily editions ────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS editions (
  id           TEXT PRIMARY KEY,
  date         TEXT NOT NULL UNIQUE,
  status       TEXT NOT NULL DEFAULT 'draft',
  title        TEXT NOT NULL,
  briefing_md  TEXT NOT NULL DEFAULT '',
  company_id   TEXT REFERENCES companies(id),
  concept_id   TEXT REFERENCES concepts(id),
  question_id  TEXT REFERENCES questions(id),
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  published_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_editions_status
  ON editions (status, date DESC);

CREATE TABLE IF NOT EXISTS edition_sections (
  id          TEXT PRIMARY KEY,
  edition_id  TEXT NOT NULL REFERENCES editions(id) ON DELETE CASCADE,
  section_key TEXT NOT NULL,
  title       TEXT NOT NULL,
  position    INTEGER NOT NULL,
  UNIQUE (edition_id, section_key)
);

CREATE TABLE IF NOT EXISTS edition_items (
  id            TEXT PRIMARY KEY,
  edition_id    TEXT NOT NULL REFERENCES editions(id) ON DELETE CASCADE,
  section_key   TEXT NOT NULL,
  position      INTEGER NOT NULL,
  article_id    TEXT REFERENCES articles(id),
  headline      TEXT NOT NULL,
  summary       TEXT NOT NULL DEFAULT '',
  why_it_matters TEXT,
  url           TEXT NOT NULL,
  source_name   TEXT NOT NULL,
  published_at  TEXT NOT NULL,
  domains_json  TEXT NOT NULL DEFAULT '[]',
  lesson_ids_json TEXT NOT NULL DEFAULT '[]',
  concept_ids_json TEXT NOT NULL DEFAULT '[]'
);

CREATE INDEX IF NOT EXISTS idx_edition_items_order
  ON edition_items (edition_id, section_key, position);

-- ── Runtime: curriculum living layer ───────────────────────────────────────

CREATE TABLE IF NOT EXISTS lesson_news_links (
  lesson_id  TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  article_id TEXT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  relevance  REAL NOT NULL DEFAULT 0.5,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (lesson_id, article_id)
);

CREATE TABLE IF NOT EXISTS concept_news_links (
  concept_id TEXT NOT NULL REFERENCES concepts(id) ON DELETE CASCADE,
  article_id TEXT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  relevance  REAL NOT NULL DEFAULT 0.5,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (concept_id, article_id)
);

CREATE TABLE IF NOT EXISTS curriculum_updates (
  id         TEXT PRIMARY KEY,
  lesson_id  TEXT REFERENCES lessons(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,
  summary    TEXT NOT NULL,
  body_md    TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS content_freshness_flags (
  id          TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id   TEXT NOT NULL,
  reason      TEXT NOT NULL,
  severity    TEXT NOT NULL DEFAULT 'medium',
  status      TEXT NOT NULL DEFAULT 'open',
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  resolved_at TEXT
);

-- ── Runtime: jobs, fetch logs, search ──────────────────────────────────────

CREATE TABLE IF NOT EXISTS ai_jobs (
  id            TEXT PRIMARY KEY,
  type          TEXT NOT NULL,
  input_ref     TEXT,
  status        TEXT NOT NULL DEFAULT 'queued',
  model         TEXT,
  prompt_version TEXT,
  input_tokens  INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cost_usd      REAL NOT NULL DEFAULT 0,
  latency_ms    INTEGER,
  error         TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  completed_at  TEXT
);

CREATE TABLE IF NOT EXISTS source_fetch_log (
  id          TEXT PRIMARY KEY,
  source_id   TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  status      TEXT NOT NULL,
  http_status INTEGER,
  items_found INTEGER NOT NULL DEFAULT 0,
  items_new   INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER,
  error       TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_fetch_log_source
  ON source_fetch_log (source_id, created_at DESC);

CREATE TABLE IF NOT EXISTS search_documents (
  id            TEXT PRIMARY KEY,
  type          TEXT NOT NULL,
  entity_id     TEXT NOT NULL,
  title         TEXT NOT NULL,
  body          TEXT NOT NULL DEFAULT '',
  metadata_json TEXT NOT NULL DEFAULT '{}',
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_search_documents_entity
  ON search_documents (type, entity_id);

-- Standalone FTS5 table. Writers insert/update rows explicitly so D1 does not
-- depend on external-content triggers.
CREATE VIRTUAL TABLE IF NOT EXISTS search_fts USING fts5(
  id UNINDEXED,
  type UNINDEXED,
  entity_id UNINDEXED,
  title,
  body,
  metadata
);

-- ── Auth (Better Auth compatible, optional) ────────────────────────────────

CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  email         TEXT UNIQUE,
  email_verified INTEGER NOT NULL DEFAULT 0,
  name          TEXT,
  image         TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token      TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  ip_address TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_sessions_user
  ON sessions (user_id);

CREATE TABLE IF NOT EXISTS user_follows (
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL,
  entity_id   TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (user_id, entity_type, entity_id)
);

-- ── Ingestion run ledger ───────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS ingest_runs (
  id          TEXT PRIMARY KEY,
  kind        TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'running',
  started_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  finished_at TEXT,
  stats_json  TEXT NOT NULL DEFAULT '{}',
  error       TEXT
);

CREATE INDEX IF NOT EXISTS idx_ingest_runs_started
  ON ingest_runs (started_at DESC);
