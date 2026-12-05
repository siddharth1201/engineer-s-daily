import type { Env } from "./types";
import { runIngestion } from "./ingest/ingest";
import { runCompanyOfDay, runCurriculumSync } from "./content/continuous";
import { composeEdition } from "./curation/edition";
import { approveEditionDrafts, enrichEdition } from "./ai/enrich";
import { hoursAgo, isoDay, nowIso } from "./lib/date";

/** Every ingest run also converts a small batch of external curriculum
 *  source files into new concepts, questions, or company profiles. */
async function ingestAndGrow(env: Env, limit: number): Promise<void> {
  await runIngestion(env, { limit });
  try {
    await runCurriculumSync(env);
  } catch (error) {
    console.warn("Curriculum sync failed", error);
  }
}

/**
 * Ingestion runs twice daily to stay inside D1 free-tier row-read limits.
 *
 * Twice is enough because sources are polled with ETag/Last-Modified — an
 * unchanged feed costs one cheap HEAD-like request and writes nothing. The
 * daily edition is composed at 05:30 UTC from whatever signal landed by then.
 */
export async function runScheduled(env: Env, cron: string): Promise<void> {
  switch (cron) {
    case "0 5 * * *":
      await ingestAndGrow(env, 6);
      return;
    case "0 17 * * *":
      await ingestAndGrow(env, 6);
      return;
    case "30 5 * * *":
      await runDailyCuration(env);
      return;
    case "0 6 * * *":
      await runCurriculumUpdate(env);
      try {
        await runCompanyOfDay(env);
      } catch (error) {
        console.warn("Company of day failed", error);
      }
      return;
    default:
      await ingestAndGrow(env, 6);
  }
}

export async function runDailyCuration(env: Env): Promise<{ published: boolean; reason?: string }> {
  const autoPublish = env.ENVIRONMENT !== "production" || env.AUTO_PUBLISH === "true";
  const date = isoDay();

  const { draft, reason } = await composeEdition(env, { date, publish: false });
  if (!draft) return { published: false, reason };

  // Editorial drafts land in the review queue. In production nothing is
  // published until a human approves them.
  await enrichEdition(env, date);

  if (!autoPublish) {
    return { published: false, reason: "Draft composed; AI editorial is awaiting human review." };
  }

  await approveEditionDrafts(env, date);
  await composeEdition(env, { date, publish: true });
  return { published: true };
}

/**
 * Daily living-layer update.
 *
 * Without embeddings this is deliberately simple: match lesson concepts against
 * recent article titles/summaries, refresh "in the news" links, and flag lessons
 * that have not been reviewed in a long time.
 */
export async function runCurriculumUpdate(env: Env): Promise<{
  links: number;
  staleFlags: number;
}> {
  const recent = await env.DB.prepare(
    `SELECT id, title, summary, domains_json FROM articles
     WHERE published_at >= ? AND status != 'rejected'
     ORDER BY published_at DESC LIMIT 100`,
  )
    .bind(hoursAgo(48))
    .all<{ id: string; title: string; summary: string; domains_json: string }>();

  const lessons = await env.DB.prepare(
    `SELECT l.id, l.title, l.concepts_json, c.name AS concept_name
     FROM lessons l
     LEFT JOIN lesson_concepts lc ON lc.lesson_id = l.id
     LEFT JOIN concepts c ON c.id = lc.concept_id
     WHERE l.status IN ('reviewed','published')`,
  ).all<{ id: string; title: string; concepts_json: string; concept_name: string | null }>();

  const byLesson = new Map<string, { name: string }[]>();
  for (const row of lessons.results ?? []) {
    const list = byLesson.get(row.id) ?? [];
    if (row.concept_name) list.push({ name: row.concept_name });
    byLesson.set(row.id, list);
  }

  let links = 0;
  const statements: D1PreparedStatement[] = [];

  for (const article of recent.results ?? []) {
    const haystack = `${article.title} ${article.summary}`.toLowerCase();
    for (const [lessonId, concepts] of byLesson) {
      const matched = concepts.filter((concept) =>
        haystack.includes(concept.name.toLowerCase()),
      );
      if (matched.length === 0) continue;
      statements.push(
        env.DB.prepare(
          `INSERT INTO lesson_news_links (lesson_id, article_id, relevance, created_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(lesson_id, article_id) DO UPDATE SET relevance = excluded.relevance`,
        ).bind(lessonId, article.id, Math.min(1, 0.5 + matched.length * 0.1), nowIso()),
      );
      links++;
    }
  }

  const stale = await env.DB.prepare(
    `SELECT id FROM lessons
     WHERE status IN ('reviewed','published')
       AND (last_reviewed_at IS NULL OR date(last_reviewed_at) <= date('now', '-180 days'))`,
  ).all<{ id: string }>();

  let staleFlags = 0;
  for (const lesson of stale.results ?? []) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO content_freshness_flags (id, entity_type, entity_id, reason, severity, status, created_at)
         VALUES (?, 'lesson', ?, 'Lesson has not been reviewed in 180 days', 'medium', 'open', ?)
         ON CONFLICT(id) DO NOTHING`,
      ).bind(`stale:${lesson.id}:${isoDay()}`, lesson.id, nowIso()),
    );
    staleFlags++;
  }

  if (statements.length > 0) {
    for (let i = 0; i < statements.length; i += 50) {
      await env.DB.batch(statements.slice(i, i + 50));
    }
  }

  if (links > 0 || staleFlags > 0) {
    await env.DB.prepare(
      `INSERT INTO curriculum_updates (id, kind, summary, created_at)
       VALUES (?, 'daily-refresh', ?, ?)`,
    )
      .bind(
        crypto.randomUUID(),
        `Linked ${links} news items to lessons; flagged ${staleFlags} stale lessons.`,
        nowIso(),
      )
      .run();
  }

  return { links, staleFlags };
}
