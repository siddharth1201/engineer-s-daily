import type { ArticleRow, Env, IngestStats, RawItem, SourceRecord } from "../types";
import { canonicalizeUrl, contentHash, sha256Hex } from "../lib/hash";
import { nowIso } from "../lib/date";
import {
  impactScore,
  inferAudience,
  inferContentTypes,
  inferDomains,
  inferImpact,
  inferLifecycle,
  inferModalities,
  isEngineeringRelevant,
} from "./classify";

export async function getDueSources(env: Env, limit = 25): Promise<SourceRecord[]> {
  const result = await env.DB.prepare(
    `SELECT * FROM sources
     WHERE active = 1
       AND (last_fetched_at IS NULL
            OR datetime(last_fetched_at) <= datetime('now', '-' || fetch_interval_minutes || ' minutes'))
     ORDER BY COALESCE(last_fetched_at, '1970-01-01T00:00:00Z') ASC
     LIMIT ?`,
  )
    .bind(limit)
    .all<SourceRecord>();
  return result.results ?? [];
}

export async function getSourceById(env: Env, id: string): Promise<SourceRecord | null> {
  return env.DB.prepare("SELECT * FROM sources WHERE id = ?").bind(id).first<SourceRecord>();
}

/** Maximum items written per source so a single batch stays comfortably within
 *  D1's per-invocation budget and query duration limits. */
export const MAX_ITEMS_PER_SOURCE = 40;

export interface FetchOutcome {
  ok: boolean;
  status: number;
  itemsFound: number;
  itemsNew: number;
  durationMs: number;
  etag?: string;
  lastModified?: string;
  error?: string;
}

interface SearchCandidate {
  id: string;
  title: string;
  summary: string;
  metadata: string;
}

/**
 * Persist one source's fetch outcome in two `DB.batch()` calls.
 *
 * Cloudflare's free plan allows 50 D1 queries per Worker invocation, and a
 * `batch()` counts as one query regardless of how many statements it contains.
 * The first batch writes the articles and reports which rows actually changed.
 * The second batch indexes only those rows, then writes the fetch log and
 * source state.
 *
 * This matters because the old path ran `DELETE FROM search_fts WHERE id = ?`
 * for every item. `id` is UNINDEXED in the FTS table, so each delete scanned
 * the whole index. A 1,300-article backfill was millions of row reads. The new
 * path deletes by the FTS rowid, which is the table's primary key.
 */
export async function saveSourceResult(
  env: Env,
  source: SourceRecord,
  outcome: FetchOutcome,
  items: RawItem[] = [],
): Promise<number> {
  const now = nowIso();
  const articleStatements: D1PreparedStatement[] = [];
  const insertPositions: number[] = [];
  const insertCandidates: SearchCandidate[] = [];
  const updatePositions: number[] = [];
  const updateCandidates: SearchCandidate[] = [];
  let relevantItems = 0;

  for (const item of items.slice(0, MAX_ITEMS_PER_SOURCE)) {
    if (!isEngineeringRelevant(source, item)) continue;
    relevantItems++;
    const canonicalUrl = canonicalizeUrl(item.url);
    const urlHash = await sha256Hex(canonicalUrl);
    const id = urlHash.slice(0, 24);
    const domains = inferDomains(source, item);
    const contentTypes = inferContentTypes(item);
    const modalities = inferModalities(item);
    const lifecycle = inferLifecycle(item);
    const impact = inferImpact(source, item);
    const audience = inferAudience(item);
    const words = item.summary ? item.summary.split(/\s+/).length : 0;
    const metadata = JSON.stringify({ source: source.name, url: canonicalUrl, domains });
    const candidate: SearchCandidate = { id, title: item.title, summary: item.summary, metadata };

    // `meta.changes` tells us whether this statement actually inserted a row.
    insertPositions.push(articleStatements.length);
    insertCandidates.push(candidate);
    articleStatements.push(
      env.DB.prepare(
        `INSERT OR IGNORE INTO articles
          (id, canonical_url, url_hash, title, author, source_id, published_at,
           fetched_at, summary, content_hash, language, word_count, read_time_minutes,
           image_url, category, domains_json, content_types_json, modalities_json,
           impact, lifecycle, audience_json, entities_json, impact_score,
           status, review_status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        id,
        canonicalUrl,
        urlHash,
        item.title,
        item.author ?? null,
        source.id,
        item.publishedAt,
        now,
        item.summary,
        contentHash(item.title, item.summary),
        "en",
        words,
        Math.max(1, Math.round(words / 200)),
        item.imageUrl ?? null,
        source.category,
        JSON.stringify(domains),
        JSON.stringify(contentTypes),
        JSON.stringify(modalities),
        impact,
        lifecycle ?? null,
        JSON.stringify(audience),
        JSON.stringify([]),
        impactScore(source, item, impact),
        "new",
        "none",
        now,
        now,
      ),
    );

    // Feeds correct headlines, summaries, and publication times after first
    // publication. Classification is refreshed too, so taxonomy changes apply
    // to the existing corpus without a full re-ingest of every source.
    updatePositions.push(articleStatements.length);
    updateCandidates.push(candidate);
    articleStatements.push(
      env.DB.prepare(
        `UPDATE articles
         SET title = ?, summary = ?, author = COALESCE(?, author),
             published_at = ?, image_url = COALESCE(?, image_url),
             content_hash = ?, word_count = ?, read_time_minutes = ?,
             domains_json = ?, content_types_json = ?, modalities_json = ?,
             impact = ?, lifecycle = ?, audience_json = ?, impact_score = ?,
             updated_at = ?
         WHERE id = ?
           AND (title != ? OR summary != ? OR domains_json != ? OR impact != ?)`,
      ).bind(
        item.title,
        item.summary,
        item.author ?? null,
        item.publishedAt,
        item.imageUrl ?? null,
        contentHash(item.title, item.summary),
        words,
        Math.max(1, Math.round(words / 200)),
        JSON.stringify(domains),
        JSON.stringify(contentTypes),
        JSON.stringify(modalities),
        impact,
        lifecycle ?? null,
        JSON.stringify(audience),
        impactScore(source, item, impact),
        now,
        id,
        item.title,
        item.summary,
        JSON.stringify(domains),
        impact,
      ),
    );
  }

  // Phase 1: write articles only. No FTS work happens for unchanged rows.
  const articleResults =
    articleStatements.length > 0 ? await env.DB.batch(articleStatements) : [];

  let inserted = 0;
  const changed = new Map<string, SearchCandidate>();

  for (let i = 0; i < insertPositions.length; i++) {
    const position = insertPositions[i] ?? -1;
    if ((articleResults[position]?.meta?.changes ?? 0) > 0) {
      inserted++;
      const candidate = insertCandidates[i];
      if (candidate) changed.set(candidate.id, candidate);
    }
  }

  for (let i = 0; i < updatePositions.length; i++) {
    const position = updatePositions[i] ?? -1;
    if ((articleResults[position]?.meta?.changes ?? 0) > 0) {
      const candidate = updateCandidates[i];
      if (candidate) changed.set(candidate.id, candidate);
    }
  }

  // Phase 2: index changed articles, then record the fetch and source state.
  const statements: D1PreparedStatement[] = [];
  for (const candidate of changed.values()) {
    const docId = `article:${candidate.id}`;
    statements.push(
      env.DB.prepare(
        `INSERT INTO search_documents
           (id, type, entity_id, title, body, metadata_json, updated_at)
         VALUES (?, 'article', ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           type = excluded.type,
           entity_id = excluded.entity_id,
           title = excluded.title,
           body = excluded.body,
           metadata_json = excluded.metadata_json,
           updated_at = excluded.updated_at`,
      ).bind(docId, candidate.id, candidate.title, candidate.summary, candidate.metadata, now),
      // Delete by FTS rowid, not the UNINDEXED id column. The rowid is the
      // primary key and maps 1:1 to search_documents.rowid.
      env.DB.prepare(
        `DELETE FROM search_fts
         WHERE rowid = (SELECT rowid FROM search_documents WHERE id = ?)`,
      ).bind(docId),
      env.DB.prepare(
        `INSERT INTO search_fts (rowid, id, type, entity_id, title, body, metadata)
         SELECT rowid, id, type, entity_id, title, body, metadata_json
         FROM search_documents WHERE id = ?`,
      ).bind(docId),
    );
  }

  statements.push(
    env.DB.prepare(
      `INSERT INTO source_fetch_log
        (id, source_id, status, http_status, items_found, items_new, duration_ms, error, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      crypto.randomUUID(),
      source.id,
      outcome.ok ? "ok" : "error",
      outcome.status,
      outcome.itemsFound,
      // `itemsNew` is an approximation of newly seen items (relevant items
      // written this run). The exact insert count is returned to the caller
      // and aggregated into the run stats.
      outcome.ok ? relevantItems : 0,
      outcome.durationMs,
      outcome.error ?? null,
      now,
    ),
  );

  if (outcome.ok) {
    statements.push(
      env.DB.prepare(
        `UPDATE sources SET
           etag = COALESCE(?, etag),
           last_modified = COALESCE(?, last_modified),
           last_fetched_at = ?,
           last_success_at = ?,
           last_error = NULL,
           error_count = 0,
           updated_at = ?
         WHERE id = ?`,
      ).bind(outcome.etag ?? null, outcome.lastModified ?? null, now, now, now, source.id),
    );
  } else {
    statements.push(
      env.DB.prepare(
        `UPDATE sources SET
           last_fetched_at = ?,
           last_error = ?,
           error_count = error_count + 1,
           updated_at = ?
         WHERE id = ?`,
      ).bind(now, outcome.error ?? `HTTP ${outcome.status}`, now, source.id),
    );
  }

  await env.DB.batch(statements);
  return inserted;
}

export interface ArticleFilters {
  category?: string;
  domain?: string;
  impact?: string;
  sourceId?: string;
  excludeSourceIds?: string[];
  q?: string;
  since?: string;
  limit?: number;
  offset?: number;
}

export async function listArticles(
  env: Env,
  filters: ArticleFilters,
): Promise<{ articles: ArticleRow[]; total: number }> {
  const where: string[] = ["1 = 1", "s.active = 1"];
  const bindings: unknown[] = [];

  if (filters.category) {
    where.push("a.category = ?");
    bindings.push(filters.category);
  }
  if (filters.domain) {
    where.push("a.domains_json LIKE ?");
    bindings.push(`%"${filters.domain}"%`);
  }
  if (filters.impact) {
    where.push("a.impact = ?");
    bindings.push(filters.impact);
  }
  if (filters.sourceId) {
    where.push("a.source_id = ?");
    bindings.push(filters.sourceId);
  }
  if (filters.excludeSourceIds?.length) {
    where.push(
      `a.source_id NOT IN (${filters.excludeSourceIds.map(() => "?").join(", ")})`,
    );
    bindings.push(...filters.excludeSourceIds);
  }
  if (filters.q) {
    where.push("(a.title LIKE ? OR a.summary LIKE ?)");
    bindings.push(`%${filters.q}%`, `%${filters.q}%`);
  }
  if (filters.since) {
    where.push("a.published_at >= ?");
    bindings.push(filters.since);
  }

  const limit = Math.min(Math.max(filters.limit ?? 20, 1), 100);
  const offset = Math.max(filters.offset ?? 0, 0);
  const whereSql = where.join(" AND ");

  const [rows, count] = await Promise.all([
    env.DB.prepare(
      `SELECT a.*, s.name AS source_name
       FROM articles a
       JOIN sources s ON s.id = a.source_id
       WHERE ${whereSql}
       ORDER BY a.published_at DESC
       LIMIT ? OFFSET ?`,
    )
      .bind(...bindings, limit, offset)
      .all<ArticleRow>(),
    env.DB.prepare(`SELECT COUNT(*) AS count FROM articles a JOIN sources s ON s.id = a.source_id WHERE ${whereSql}`)
      .bind(...bindings)
      .first<{ count: number }>(),
  ]);

  return { articles: rows.results ?? [], total: count?.count ?? 0 };
}

export async function getArticle(env: Env, id: string): Promise<ArticleRow | null> {
  return env.DB.prepare(
    `SELECT a.*, s.name AS source_name
     FROM articles a JOIN sources s ON s.id = a.source_id
     WHERE a.id = ?`,
  )
    .bind(id)
    .first<ArticleRow>();
}

export async function getCluster(env: Env, clusterId: string): Promise<ArticleRow[]> {
  const result = await env.DB.prepare(
    `SELECT a.*, s.name AS source_name
     FROM articles a JOIN sources s ON s.id = a.source_id
     WHERE a.cluster_id = ?
     ORDER BY a.published_at DESC`,
  )
    .bind(clusterId)
    .all<ArticleRow>();
  return result.results ?? [];
}

export async function recentArticles(
  env: Env,
  options: { category?: string; since: string; limit: number },
): Promise<ArticleRow[]> {
  const params: unknown[] = [options.since];
  let sql = `SELECT a.*, s.name AS source_name, s.reputation, s.tier, s.official
             FROM articles a JOIN sources s ON s.id = a.source_id
             WHERE a.published_at >= ? AND a.status != 'rejected' AND s.active = 1`;
  if (options.category) {
    sql += " AND a.category = ?";
    params.push(options.category);
  }
  sql += " ORDER BY a.published_at DESC LIMIT ?";
  params.push(options.limit);
  const result = await env.DB.prepare(sql)
    .bind(...params)
    .all<ArticleRow & { reputation: number; tier: number; official: number }>();
  return result.results ?? [];
}

export async function ingestSummary(env: Env, stats: IngestStats): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO ingest_runs (id, kind, status, finished_at, stats_json)
     VALUES (?, 'ingest', ?, ?, ?)`,
  )
    .bind(
      crypto.randomUUID(),
      stats.sourcesFailed > 0 && stats.sourcesFetched === stats.sourcesFailed ? "failed" : "ok",
      nowIso(),
      JSON.stringify(stats),
    )
    .run();
}
