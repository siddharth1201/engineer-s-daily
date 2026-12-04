export interface Env {
  DB: D1Database;
  KV: KVNamespace;
  AI?: Ai;
  ENVIRONMENT: string;
  SITE_URL: string;
  ADMIN_TOKEN?: string;
  AUTO_PUBLISH?: string;
  INGEST_MAX_SOURCES?: string;
  EDITORIAL_PROVIDER?: "workers-ai" | "anthropic" | "openai" | "heuristic";
  EDITORIAL_MODEL?: string;
  ANTHROPIC_API_KEY?: string;
  ANTHROPIC_MODEL?: string;
  OPENAI_API_KEY?: string;
  OPENAI_MODEL?: string;
}

export type AiDomain =
  | "research"
  | "models"
  | "products"
  | "coding"
  | "content"
  | "agents"
  | "infrastructure"
  | "enterprise"
  | "consumer"
  | "safety"
  | "policy"
  | "open-source";

export type Category = "ai" | "engineering";

export type Impact = "major" | "notable" | "minor";

export interface RawItem {
  title: string;
  url: string;
  author?: string;
  publishedAt: string;
  summary: string;
  imageUrl?: string;
  guid?: string;
  tags?: string[];
}

export interface SourceRecord {
  id: string;
  name: string;
  homepage: string;
  feed_url: string | null;
  url_pattern: string | null;
  adapter: string;
  tier: number;
  category: Category;
  domains_json: string;
  official: number;
  active: number;
  reputation: number;
  fetch_interval_minutes: number;
  company_slug: string | null;
  region: string;
  headers_json: string | null;
  etag: string | null;
  last_modified: string | null;
  last_fetched_at: string | null;
  last_success_at: string | null;
  last_error: string | null;
  error_count: number;
}

export interface ArticleRow {
  id: string;
  canonical_url: string;
  url_hash: string;
  title: string;
  author: string | null;
  source_id: string;
  source_name?: string;
  published_at: string;
  fetched_at: string;
  summary: string;
  content_hash: string | null;
  language: string;
  word_count: number;
  read_time_minutes: number;
  image_url: string | null;
  category: Category;
  domains_json: string;
  content_types_json: string;
  modalities_json: string;
  impact: Impact;
  lifecycle: string | null;
  audience_json: string;
  entities_json: string;
  cluster_id: string | null;
  impact_score: number;
  why_it_matters: string | null;
  key_takeaways_json: string;
  embedding_id: string | null;
  status: string;
  review_status: string;
  ai_job_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface EditionItemDraft {
  section: string;
  position: number;
  articleId?: string;
  headline: string;
  summary: string;
  whyItMatters?: string;
  url: string;
  sourceName: string;
  publishedAt: string;
  domains: AiDomain[];
  lessonIds?: string[];
  conceptIds?: string[];
}

export interface EditionDraft {
  date: string;
  title: string;
  briefingMd: string;
  sections: { key: string; title: string; position: number }[];
  items: EditionItemDraft[];
  companyId?: string;
  conceptId?: string;
  questionId?: string;
}

export interface IngestStats {
  sourcesDue: number;
  sourcesFetched: number;
  sourcesFailed: number;
  itemsFound: number;
  itemsNew: number;
  durationMs: number;
}

export interface FetchResult {
  ok: boolean;
  status: number;
  items: RawItem[];
  etag?: string;
  lastModified?: string;
  error?: string;
  notModified?: boolean;
}
