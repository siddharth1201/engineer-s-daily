import { Hono } from "hono";
import type { Env } from "../types";
import { json } from "../lib/http";
import { hoursAgo } from "../lib/date";
import { mapArticle, mapCompany, mapConcept, mapQuestion } from "../lib/map";
import { recentArticles } from "../ingest/store";
import { getLatestEdition } from "../curation/edition";

interface EditionShape {
  company_id?: string | null;
  concept_id?: string | null;
  question_id?: string | null;
}

/**
 * One request for the homepage. Previously the Astro page made four or five
 * separate API calls; that multiplied Worker subrequests and D1 reads on every
 * cold page view. This aggregates the edition and its daily curriculum links.
 */
export const homeRoutes = new Hono<{ Bindings: Env }>();

homeRoutes.get("/", async (c) => {
  const edition = (await getLatestEdition(c.env)) as EditionShape | null;

  let company = null;
  let concept = null;
  let question = null;

  if (edition) {
    const [companyRow, conceptRow, questionRow] = await Promise.all([
      edition.company_id
        ? c.env.DB.prepare("SELECT * FROM companies WHERE id = ?").bind(edition.company_id).first()
        : Promise.resolve(null),
      edition.concept_id
        ? c.env.DB.prepare("SELECT * FROM concepts WHERE id = ?").bind(edition.concept_id).first()
        : Promise.resolve(null),
      edition.question_id
        ? c.env.DB.prepare("SELECT * FROM questions WHERE id = ?").bind(edition.question_id).first()
        : Promise.resolve(null),
    ]);

    company = companyRow ? mapCompany(companyRow as Record<string, unknown>) : null;
    concept = conceptRow ? mapConcept(conceptRow as Record<string, unknown>) : null;
    question = questionRow ? mapQuestion(questionRow as Record<string, unknown>) : null;
  }

  let fallbackNews: { articles: ReturnType<typeof mapArticle>[]; total: number } | null = null;
  if (!edition) {
    const rows = await recentArticles(c.env, { since: hoursAgo(72), limit: 12 });
    fallbackNews = { articles: rows.map(mapArticle), total: rows.length };
  }

  return json(
    {
      edition,
      company,
      concept,
      question,
      fallbackNews,
    },
    200,
    60,
  );
});
