import type { AiDomain, EditionDraft, EditionItemDraft, Env } from "../types";
import { hoursAgo, isoDay } from "../lib/date";
import { recentArticles } from "../ingest/store";
import { pendingForEdition } from "../ai/enrich";
import {
  domainLabel,
  sectionTitle,
  selectForEdition,
  type Candidate,
  type SelectedArticle,
} from "./select";

function dayOfYear(date: Date): number {
  const start = new Date(Date.UTC(date.getUTCFullYear(), 0, 0));
  return Math.floor((date.getTime() - start.getTime()) / 86_400_000);
}

async function pickDeterministic(
  env: Env,
  table: "companies" | "concepts" | "questions",
  date: Date,
): Promise<string | undefined> {
  const statuses = table === "questions" ? "('reviewed','published')" : "('published')";
  const result = await env.DB.prepare(
    `SELECT id FROM ${table} WHERE status IN ${statuses} ORDER BY id`,
  ).all<{ id: string }>();
  const ids = (result.results ?? []).map((row) => row.id);
  if (ids.length === 0) return undefined;
  return ids[dayOfYear(date) % ids.length];
}

function buildBriefing(
  ai: SelectedArticle[],
  engineering: SelectedArticle[],
  date: string,
): string {
  const domains = [...new Set(ai.map((article) => article.primaryDomain))];
  const lines: string[] = [];

  lines.push(`# ${date}`);
  lines.push("");
  lines.push(
    `Today's edition leads with ${ai.length} AI ${ai.length === 1 ? "story" : "stories"} across ${domains
      .map((domain) => domainLabel(domain))
      .join(", ")}. The engineering section adds ${engineering.length} ${engineering.length === 1 ? "item" : "items"} on systems and infrastructure.`,
  );
  lines.push("");
  lines.push("## Today in AI");
  lines.push("");

  for (const article of ai) {
    lines.push(`### ${article.title}`);
    lines.push("");
    if (article.summary) {
      lines.push(article.summary);
      lines.push("");
    }
    lines.push(
      `*${article.source_name ?? article.source_id} · ${article.published_at.slice(0, 10)} · [Read the source](${article.canonical_url})*`,
    );
    lines.push("");
  }

  if (engineering.length > 0) {
    lines.push("## Engineering & systems");
    lines.push("");
    for (const article of engineering) {
      lines.push(`### ${article.title}`);
      lines.push("");
      if (article.summary) {
        lines.push(article.summary);
        lines.push("");
      }
      lines.push(
        `*${article.source_name ?? article.source_id} · ${article.published_at.slice(0, 10)} · [Read the source](${article.canonical_url})*`,
      );
      lines.push("");
    }
  }

  return lines.join("\n").trim();
}

function toItem(article: SelectedArticle, position: number): EditionItemDraft {
  let domains: AiDomain[] = [];
  try {
    domains = JSON.parse(article.domains_json) as AiDomain[];
  } catch {
    domains = [article.primaryDomain];
  }
  return {
    section: article.sectionKey,
    position,
    articleId: article.id,
    headline: article.title,
    summary: article.summary,
    whyItMatters:
      article.review_status === "approved" ? article.why_it_matters ?? undefined : undefined,
    url: article.canonical_url,
    sourceName: article.source_name ?? article.source_id,
    publishedAt: article.published_at,
    domains,
  };
}

export interface ComposeResult {
  draft: EditionDraft | null;
  reason?: string;
}

export async function composeEdition(
  env: Env,
  options: { date?: string; publish?: boolean } = {},
): Promise<ComposeResult> {
  const date = options.date ?? isoDay();
  const dateObj = new Date(`${date}T00:00:00.000Z`);
  const since = hoursAgo(72, dateObj);
  const [aiRows, engineeringRows] = await Promise.all([
    recentArticles(env, { category: "ai", since, limit: 300 }),
    recentArticles(env, { category: "engineering", since, limit: 200 }),
  ]);
  const candidates = [...aiRows, ...engineeringRows] as Candidate[];

  const selection = selectForEdition(candidates);
  const total = selection.ai.length + selection.engineering.length;

  if (selection.ai.length === 0 || total < 3) {
    return {
      draft: null,
      reason: `Not enough fresh signal (${selection.ai.length} AI, ${selection.engineering.length} engineering).`,
    };
  }

  const [companyId, conceptId, questionId] = await Promise.all([
    pickDeterministic(env, "companies", dateObj),
    pickDeterministic(env, "concepts", dateObj),
    pickDeterministic(env, "questions", dateObj),
  ]);

  const orderedSections = [
    ...new Set(selection.ai.map((article) => article.sectionKey)),
    ...(selection.engineering.length > 0 ? ["engineering"] : []),
  ];

  const items: EditionItemDraft[] = [];
  for (const section of orderedSections) {
    const sectionArticles =
      section === "engineering"
        ? selection.engineering
        : selection.ai.filter((article) => article.sectionKey === section);
    sectionArticles
      .sort((a, b) => b.score - a.score)
      .forEach((article, index) => items.push(toItem(article, index + 1)));
  }

  const draft: EditionDraft = {
    date,
    title: `Engineer Daily — ${date}`,
    briefingMd: buildBriefing(selection.ai, selection.engineering, date),
    sections: orderedSections.map((key, index) => ({
      key,
      title: sectionTitle(key),
      position: index + 1,
    })),
    items,
    companyId,
    conceptId,
    questionId,
  };

  await persistEdition(env, draft, options.publish === true);
  return { draft };
}

async function persistEdition(env: Env, draft: EditionDraft, publish: boolean): Promise<void> {
  const editionId = `ed-${draft.date}`;
  const status = publish ? "published" : "draft";
  const publishedAt = publish ? new Date().toISOString() : null;

  const statements: D1PreparedStatement[] = [
    env.DB.prepare(
      `INSERT INTO editions
        (id, date, status, title, briefing_md, company_id, concept_id, question_id, published_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(date) DO UPDATE SET
         status = excluded.status,
         title = excluded.title,
         briefing_md = excluded.briefing_md,
         company_id = excluded.company_id,
         concept_id = excluded.concept_id,
         question_id = excluded.question_id,
         published_at = excluded.published_at,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
    ).bind(
      editionId,
      draft.date,
      status,
      draft.title,
      draft.briefingMd,
      draft.companyId ?? null,
      draft.conceptId ?? null,
      draft.questionId ?? null,
      publishedAt,
    ),
    env.DB.prepare("DELETE FROM edition_sections WHERE edition_id = ?").bind(editionId),
    env.DB.prepare("DELETE FROM edition_items WHERE edition_id = ?").bind(editionId),
  ];

  for (const section of draft.sections) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO edition_sections (id, edition_id, section_key, title, position)
         VALUES (?, ?, ?, ?, ?)`,
      ).bind(
        `${editionId}:${section.key}`,
        editionId,
        section.key,
        section.title,
        section.position,
      ),
    );
  }

  for (const item of draft.items) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO edition_items
          (id, edition_id, section_key, position, article_id, headline, summary,
           why_it_matters, url, source_name, published_at, domains_json,
           lesson_ids_json, concept_ids_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        `${editionId}:${item.section}:${item.position}`,
        editionId,
        item.section,
        item.position,
        item.articleId ?? null,
        item.headline,
        item.summary,
        item.whyItMatters ?? null,
        item.url,
        item.sourceName,
        item.publishedAt,
        JSON.stringify(item.domains),
        JSON.stringify(item.lessonIds ?? []),
        JSON.stringify(item.conceptIds ?? []),
      ),
    );
  }

  await env.DB.batch(statements);
}

export async function publishEdition(
  env: Env,
  date: string,
  options: { force?: boolean } = {},
): Promise<{ ok: boolean; pending: number; blocked: boolean; reason?: string }> {
  const edition = await env.DB.prepare(
    `SELECT e.id, (SELECT COUNT(*) FROM edition_items ei WHERE ei.edition_id = e.id) AS items
     FROM editions e WHERE e.date = ?`,
  )
    .bind(date)
    .first<{ id: string; items: number }>();
  if (!edition) return { ok: false, pending: 0, blocked: false, reason: "Edition not found" };
  if (edition.items === 0) {
    return {
      ok: false,
      pending: 0,
      blocked: true,
      reason: "Edition has no items; compose it before publishing.",
    };
  }

  const pending = await pendingForEdition(env, date);
  const requiresReview = env.ENVIRONMENT === "production" && env.AUTO_PUBLISH !== "true";
  if (pending > 0 && requiresReview && !options.force) {
    return { ok: false, pending, blocked: true, reason: "AI editorial drafts are awaiting review." };
  }

  const result = await env.DB.prepare(
    `UPDATE editions
     SET status = 'published',
         published_at = COALESCE(published_at, ?),
         updated_at = ?
     WHERE date = ?`,
  )
    .bind(new Date().toISOString(), new Date().toISOString(), date)
    .run();
  return { ok: (result.meta.changes ?? 0) > 0, pending, blocked: false };
}

export async function getEdition(env: Env, date: string): Promise<unknown | null> {
  const edition = await env.DB.prepare("SELECT * FROM editions WHERE date = ?")
    .bind(date)
    .first();
  if (!edition) return null;

  const [sections, items] = await Promise.all([
    env.DB.prepare(
      "SELECT section_key, title, position FROM edition_sections WHERE edition_id = ? ORDER BY position",
    )
      .bind((edition as { id: string }).id)
      .all(),
    env.DB.prepare(
      `SELECT ei.*, a.source_id AS source_id, s.company_slug AS company_slug,
              a.read_time_minutes AS read_time_minutes
       FROM edition_items ei
       LEFT JOIN articles a ON a.id = ei.article_id
       LEFT JOIN sources s ON s.id = a.source_id
       WHERE ei.edition_id = ?
       ORDER BY ei.section_key, ei.position`,
    )
      .bind((edition as { id: string }).id)
      .all(),
  ]);

  return {
    ...edition,
    sections: sections.results ?? [],
    items: items.results ?? [],
  };
}

export async function getLatestEdition(
  env: Env,
  options: { includeDrafts?: boolean } = {},
): Promise<unknown | null> {
  const statusFilter = options.includeDrafts ? "('published','draft')" : "('published')";
  const edition = await env.DB.prepare(
    `SELECT * FROM editions WHERE status IN ${statusFilter} ORDER BY date DESC LIMIT 1`,
  ).first();
  if (!edition) return null;
  return getEdition(env, (edition as { date: string }).date);
}
