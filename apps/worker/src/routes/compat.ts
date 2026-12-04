import { Hono } from "hono";
import type { Env } from "../types";
import { json, notFound, parseLimit } from "../lib/http";
import type { ArticleRow } from "../types";
import { getLatestEdition } from "../curation/edition";
import { listArticles, recentArticles } from "../ingest/store";
import { hoursAgo } from "../lib/date";
import { mapCompany, mapConcept, mapQuestion } from "../lib/map";

/**
 * Backwards-compatible endpoints for the pre-rewrite React client.
 * The Astro site uses the v1 routes directly. These can be removed once the
 * old client is retired.
 */
export const compatRoutes = new Hono<{ Bindings: Env }>();

function oldCategory(category: string | undefined): string {
  if (!category) return "AI";
  const normalized = category.toLowerCase();
  if (normalized === "engineering" || normalized === "systems") return "Engineering";
  return "AI";
}

function toOldArticle(row: ArticleRow) {
  const url = String(row.canonical_url ?? "");
  let domain = String(row.source_id ?? "");
  try {
    domain = new URL(url).hostname.replace(/^www\./, "");
  } catch {
    // keep source id
  }
  return {
    id: row.id,
    title: row.title,
    author: row.author ?? row.source_name ?? row.source_id,
    source: row.source_name ?? row.source_id,
    domain,
    date: row.published_at,
    category: oldCategory(String(row.category ?? "ai")),
    summary: row.summary,
    url,
    thumbnail: row.image_url ?? undefined,
    readTime: row.read_time_minutes ?? 1,
    tags: JSON.parse(String(row.domains_json ?? "[]")),
    qualityScore: row.impact_score ?? 0.5,
  };
}

compatRoutes.get("/daily", async (c) => {
  const includeDrafts = c.env.ENVIRONMENT !== "production";
  const edition = (await getLatestEdition(c.env, { includeDrafts })) as
    | {
        date: string;
        company_id?: string;
        concept_id?: string;
        question_id?: string;
        items: Record<string, unknown>[];
      }
    | null;

  if (!edition) {
    const rows = await recentArticles(c.env, { since: hoursAgo(72), limit: 8 });
    if (rows.length === 0) {
      return json({ error: "Daily picks not yet generated. Try again after 05:30 UTC." }, 503, 0);
    }
    return json({
      date: new Date().toISOString().slice(0, 10),
      articles: rows.map(toOldArticle),
      company: null,
      concept: null,
      interviewQuestion: null,
    });
  }

  const [company, concept, question] = await Promise.all([
    edition.company_id
      ? c.env.DB.prepare("SELECT * FROM companies WHERE id = ?").bind(edition.company_id).first()
      : null,
    edition.concept_id
      ? c.env.DB.prepare("SELECT * FROM concepts WHERE id = ?").bind(edition.concept_id).first()
      : null,
    edition.question_id
      ? c.env.DB.prepare("SELECT * FROM questions WHERE id = ?").bind(edition.question_id).first()
      : null,
  ]);

  const companyRecord = company ? mapCompany(company as Record<string, unknown>) : null;
  const conceptRecord = concept ? mapConcept(concept as Record<string, unknown>) : null;

  return json({
    date: edition.date,
    articles: edition.items
      .filter((item) => item.article_id)
      .map((item) => ({
        id: item.article_id,
        title: item.headline,
        author: item.source_name,
        source: item.source_name,
        domain: "",
        date: item.published_at,
        category: String(item.section_key).startsWith("engineering") ? "Engineering" : "AI",
        summary: item.summary,
        url: item.url,
        thumbnail: undefined,
        readTime: 2,
        tags: JSON.parse(String(item.domains_json ?? "[]")),
        qualityScore: 0.8,
      })),
    company: companyRecord
      ? {
          id: companyRecord.id,
          name: companyRecord.name,
          logo: companyRecord.logo ?? "",
          tagline: companyRecord.tagline,
          interestingFact: companyRecord.interestingFact,
        }
      : null,
    concept: conceptRecord
      ? {
          id: conceptRecord.id,
          name: conceptRecord.name,
          simpleExplanation: conceptRecord.simpleExplanation,
          category: conceptRecord.category,
        }
      : null,
    interviewQuestion: question ? mapQuestion(question as Record<string, unknown>) : null,
  });
});

compatRoutes.get("/feed", async (c) => {
  const url = new URL(c.req.url);
  const category = url.searchParams.get("category") ?? "AI";
  const limit = parseLimit(url.searchParams.get("limit"), 30, 50);
  const { articles } = await listArticles(c.env, {
    category: category.toLowerCase() === "engineering" ? "engineering" : "ai",
    limit,
  });
  return json(articles.map(toOldArticle));
});

compatRoutes.get("/company/:id", async (c) => {
  const row = await c.env.DB.prepare("SELECT * FROM companies WHERE id = ?")
    .bind(c.req.param("id"))
    .first();
  if (!row) return notFound("Company not found");
  return json(mapCompany(row as Record<string, unknown>));
});

compatRoutes.get("/concept/:id", async (c) => {
  const row = await c.env.DB.prepare("SELECT * FROM concepts WHERE id = ?")
    .bind(c.req.param("id"))
    .first();
  if (!row) return notFound("Concept not found");
  return json(mapConcept(row as Record<string, unknown>));
});
