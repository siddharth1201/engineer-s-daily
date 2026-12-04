import type { ArticleRow, Env } from "../types";
import { nowIso } from "../lib/date";
import { generateEditorial } from "./editorial";

export interface EnrichResult {
  enriched: number;
  skipped: number;
  failed: number;
  providers: Record<string, number>;
}

export interface ReviewItem {
  id: string;
  title: string;
  summary: string;
  url: string;
  sourceName: string;
  whyItMatters: string | null;
  keyTakeaways: string[];
  reviewStatus: string;
  aiJobId: string | null;
  updatedAt: string;
}

function parseTakeaways(value: string | null | undefined): string[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export async function enrichEdition(
  env: Env,
  date: string,
  options: { force?: boolean } = {},
): Promise<EnrichResult> {
  const editionId = `ed-${date}`;
  const rows = await env.DB.prepare(
    `SELECT a.*, s.name AS source_name
     FROM articles a
     JOIN sources s ON s.id = a.source_id
     WHERE a.id IN (SELECT article_id FROM edition_items WHERE edition_id = ?)`,
  )
    .bind(editionId)
    .all<ArticleRow>();

  const result: EnrichResult = { enriched: 0, skipped: 0, failed: 0, providers: {} };

  for (const article of rows.results ?? []) {
    if (!options.force && (article.review_status === "approved" || article.review_status === "rejected")) {
      result.skipped++;
      continue;
    }

    const jobId = crypto.randomUUID();
    const started = nowIso();
    await env.DB.prepare(
      `INSERT INTO ai_jobs (id, type, input_ref, status, prompt_version, created_at)
       VALUES (?, 'editorial', ?, 'running', 'v1', ?)`,
    )
      .bind(jobId, article.id, started)
      .run();

    try {
      const draft = await generateEditorial(env, article);
      const updatedAt = nowIso();
      await env.DB.batch([
        env.DB.prepare(
          `UPDATE articles
           SET why_it_matters = ?, key_takeaways_json = ?, review_status = 'pending',
               ai_job_id = ?, updated_at = ?
           WHERE id = ?`,
        ).bind(
          draft.whyItMatters,
          JSON.stringify(draft.keyTakeaways),
          jobId,
          updatedAt,
          article.id,
        ),
        env.DB.prepare(
          `UPDATE ai_jobs
           SET status = 'completed', model = ?, latency_ms = ?, completed_at = ?
           WHERE id = ?`,
        ).bind(`${draft.provider}:${draft.model}`, draft.latencyMs, updatedAt, jobId),
      ]);
      result.enriched++;
      result.providers[draft.provider] = (result.providers[draft.provider] ?? 0) + 1;
    } catch (error) {
      result.failed++;
      await env.DB.prepare(
        `UPDATE ai_jobs SET status = 'failed', error = ?, completed_at = ? WHERE id = ?`,
      )
        .bind(String(error), nowIso(), jobId)
        .run();
    }
  }

  return result;
}

export async function listReviewQueue(
  env: Env,
  options: { status?: string; limit?: number } = {},
): Promise<ReviewItem[]> {
  const status = options.status ?? "pending";
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
  const rows = await env.DB.prepare(
    `SELECT a.id, a.title, a.summary, a.canonical_url, a.why_it_matters,
            a.key_takeaways_json, a.review_status, a.ai_job_id, a.updated_at,
            s.name AS source_name
     FROM articles a
     JOIN sources s ON s.id = a.source_id
     WHERE a.why_it_matters IS NOT NULL AND a.review_status = ?
     ORDER BY a.updated_at DESC
     LIMIT ?`,
  )
    .bind(status, limit)
    .all<Record<string, unknown>>();

  return (rows.results ?? []).map((row) => ({
    id: String(row.id),
    title: String(row.title),
    summary: String(row.summary ?? ""),
    url: String(row.canonical_url),
    sourceName: String(row.source_name ?? ""),
    whyItMatters: row.why_it_matters ? String(row.why_it_matters) : null,
    keyTakeaways: parseTakeaways(row.key_takeaways_json as string),
    reviewStatus: String(row.review_status),
    aiJobId: row.ai_job_id ? String(row.ai_job_id) : null,
    updatedAt: String(row.updated_at),
  }));
}

export interface ReviewEdits {
  whyItMatters?: string;
  keyTakeaways?: string[];
}

export async function reviewArticle(
  env: Env,
  articleId: string,
  decision: "approve" | "reject",
  edits: ReviewEdits = {},
): Promise<boolean> {
  if (decision === "reject") {
    const result = await env.DB.prepare(
      `UPDATE articles
       SET review_status = 'rejected', why_it_matters = NULL,
           key_takeaways_json = '[]', updated_at = ?
       WHERE id = ?`,
    )
      .bind(nowIso(), articleId)
      .run();
    return (result.meta.changes ?? 0) > 0;
  }

  const existing = await env.DB.prepare(
    "SELECT why_it_matters, key_takeaways_json FROM articles WHERE id = ?",
  )
    .bind(articleId)
    .first<{ why_it_matters: string | null; key_takeaways_json: string | null }>();
  if (!existing) return false;

  const why = edits.whyItMatters?.trim() || existing.why_it_matters;
  if (!why) return false;
  const takeaways = edits.keyTakeaways ?? parseTakeaways(existing.key_takeaways_json);

  const result = await env.DB.prepare(
    `UPDATE articles
     SET review_status = 'approved', why_it_matters = ?,
         key_takeaways_json = ?, updated_at = ?
     WHERE id = ?`,
  )
    .bind(why, JSON.stringify(takeaways), nowIso(), articleId)
    .run();
  return (result.meta.changes ?? 0) > 0;
}

/** Dev-only convenience: approve every pending draft in an edition. */
export async function approveEditionDrafts(env: Env, date: string): Promise<number> {
  const result = await env.DB.prepare(
    `UPDATE articles
     SET review_status = 'approved', updated_at = ?
     WHERE id IN (SELECT article_id FROM edition_items WHERE edition_id = ?)
       AND why_it_matters IS NOT NULL
       AND review_status = 'pending'`,
  )
    .bind(nowIso(), `ed-${date}`)
    .run();
  return result.meta.changes ?? 0;
}

export async function pendingForEdition(env: Env, date: string): Promise<number> {
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS count
     FROM articles a
     JOIN edition_items ei ON ei.article_id = a.id
     WHERE ei.edition_id = ?
       AND a.why_it_matters IS NOT NULL
       AND a.review_status = 'pending'`,
  )
    .bind(`ed-${date}`)
    .first<{ count: number }>();
  return row?.count ?? 0;
}
