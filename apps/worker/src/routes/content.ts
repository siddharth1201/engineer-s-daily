import { Hono } from "hono";
import type { Env } from "../types";
import { json, notFound, parseLimit } from "../lib/http";
import {
  mapCompany,
  mapConcept,
  mapLesson,
  mapPath,
  mapQuestion,
} from "../lib/map";

export const contentRoutes = new Hono<{ Bindings: Env }>();

// ── Companies ──────────────────────────────────────────────────────────────

contentRoutes.get("/companies", async (c) => {
  const url = new URL(c.req.url);
  const limit = parseLimit(url.searchParams.get("limit"), 50, 200);
  const offset = Number.parseInt(url.searchParams.get("offset") ?? "0", 10) || 0;
  const region = url.searchParams.get("region");
  const sector = url.searchParams.get("sector");
  const q = url.searchParams.get("q");

  const where = ["status = 'published'"];
  const bindings: unknown[] = [];
  if (region) {
    where.push("regions_json LIKE ?");
    bindings.push(`%${region}%`);
  }
  if (sector) {
    where.push("sectors_json LIKE ?");
    bindings.push(`%${sector}%`);
  }
  if (q) {
    where.push("(name LIKE ? OR tagline LIKE ? OR impact_summary LIKE ?)");
    bindings.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }

  const rows = await c.env.DB.prepare(
    `SELECT * FROM companies WHERE ${where.join(" AND ")} ORDER BY name LIMIT ? OFFSET ?`,
  )
    .bind(...bindings, limit, offset)
    .all();
  return json({ companies: (rows.results ?? []).map(mapCompany) }, 200, 300);
});

contentRoutes.get("/companies/:id", async (c) => {
  const row = await c.env.DB.prepare("SELECT * FROM companies WHERE id = ?")
    .bind(c.req.param("id"))
    .first();
  if (!row) return notFound("Company not found");
  const record = row as Record<string, unknown>;

  const [concepts, related] = await Promise.all([
    c.env.DB.prepare(
      "SELECT concept_id FROM company_concepts WHERE company_id = ? ORDER BY concept_id",
    )
      .bind(record.id)
      .all<{ concept_id: string }>(),
    c.env.DB.prepare(
      "SELECT to_id FROM company_relations WHERE from_id = ? ORDER BY to_id",
    )
      .bind(record.id)
      .all<{ to_id: string }>(),
  ]);

  return json(
    {
      ...mapCompany(record),
      relatedConcepts: (concepts.results ?? []).map((item) => item.concept_id),
      relatedCompanies: (related.results ?? []).map((item) => item.to_id),
    },
    200,
    600,
  );
});

// ── Concepts ───────────────────────────────────────────────────────────────

contentRoutes.get("/concepts", async (c) => {
  const url = new URL(c.req.url);
  const limit = parseLimit(url.searchParams.get("limit"), 100, 200);
  const category = url.searchParams.get("category");
  const rows = category
    ? await c.env.DB.prepare(
        "SELECT * FROM concepts WHERE status = 'published' AND category = ? ORDER BY name LIMIT ?",
      )
        .bind(category, limit)
        .all()
    : await c.env.DB.prepare(
        "SELECT * FROM concepts WHERE status = 'published' ORDER BY name LIMIT ?",
      )
        .bind(limit)
        .all();
  return json({ concepts: (rows.results ?? []).map(mapConcept) }, 200, 300);
});

contentRoutes.get("/concepts/:id", async (c) => {
  const row = await c.env.DB.prepare("SELECT * FROM concepts WHERE id = ?")
    .bind(c.req.param("id"))
    .first();
  if (!row) return notFound("Concept not found");
  const record = row as Record<string, unknown>;

  const [lessons, news] = await Promise.all([
    c.env.DB.prepare(
      `SELECT l.* FROM lessons l
       JOIN lesson_concepts lc ON lc.lesson_id = l.id
       WHERE lc.concept_id = ? AND l.status IN ('reviewed','published')
       ORDER BY l.title`,
    )
      .bind(record.id)
      .all(),
    c.env.DB.prepare(
      `SELECT a.*, s.name AS source_name FROM concept_news_links cnl
       JOIN articles a ON a.id = cnl.article_id
       JOIN sources s ON s.id = a.source_id
       WHERE cnl.concept_id = ?
       ORDER BY a.published_at DESC LIMIT 10`,
    )
      .bind(record.id)
      .all(),
  ]);

  return json(
    {
      ...mapConcept(record),
      lessons: (lessons.results ?? []).map((lesson) => mapLesson(lesson as Record<string, unknown>)),
      inTheNews: (news.results ?? []).map((article) => ({
        id: article.id,
        title: article.title,
        url: article.canonical_url,
        publishedAt: article.published_at,
        sourceName: article.source_name,
      })),
    },
    200,
    300,
  );
});

// ── Lessons and paths ──────────────────────────────────────────────────────

contentRoutes.get("/lessons", async (c) => {
  const url = new URL(c.req.url);
  const pathId = url.searchParams.get("path");
  const rows = pathId
    ? await c.env.DB.prepare(
        `SELECT * FROM lessons WHERE status IN ('reviewed','published') AND path_id = ?
         ORDER BY title`,
      )
        .bind(pathId)
        .all()
    : await c.env.DB.prepare(
        "SELECT * FROM lessons WHERE status IN ('reviewed','published') ORDER BY title",
      ).all();
  return json({ lessons: (rows.results ?? []).map((row) => mapLesson(row as Record<string, unknown>)) }, 200, 300);
});

contentRoutes.get("/lessons/:slug/news", async (c) => {
  const slug = c.req.param("slug");
  const lesson = await c.env.DB.prepare("SELECT id FROM lessons WHERE slug = ? OR id = ?")
    .bind(slug, slug)
    .first<{ id: string }>();
  if (!lesson) return notFound("Lesson not found");

  const rows = await c.env.DB.prepare(
    `SELECT a.*, s.name AS source_name, lnl.relevance
     FROM lesson_news_links lnl
     JOIN articles a ON a.id = lnl.article_id
     JOIN sources s ON s.id = a.source_id
     WHERE lnl.lesson_id = ?
     ORDER BY a.published_at DESC LIMIT 20`,
  )
    .bind(lesson.id)
    .all();
  return json({ lessonId: lesson.id, articles: rows.results ?? [] }, 200, 120);
});

contentRoutes.get("/lessons/:slug", async (c) => {
  const slug = c.req.param("slug");
  const row = await c.env.DB.prepare("SELECT * FROM lessons WHERE slug = ? OR id = ?")
    .bind(slug, slug)
    .first();
  if (!row) return notFound("Lesson not found");
  const record = row as Record<string, unknown>;

  const [concepts, news, path] = await Promise.all([
    c.env.DB.prepare(
      `SELECT c.* FROM concepts c
       JOIN lesson_concepts lc ON lc.concept_id = c.id
       WHERE lc.lesson_id = ? ORDER BY c.name`,
    )
      .bind(record.id)
      .all(),
    c.env.DB.prepare(
      `SELECT a.*, s.name AS source_name FROM lesson_news_links lnl
       JOIN articles a ON a.id = lnl.article_id
       JOIN sources s ON s.id = a.source_id
       WHERE lnl.lesson_id = ? ORDER BY a.published_at DESC LIMIT 10`,
    )
      .bind(record.id)
      .all(),
    c.env.DB.prepare("SELECT * FROM paths WHERE id = ?").bind(record.path_id).first(),
  ]);

  return json(
    {
      ...mapLesson(record, true),
      path: path ? mapPath(path as Record<string, unknown>) : null,
      concepts: (concepts.results ?? []).map((concept) => mapConcept(concept as Record<string, unknown>)),
      inTheNews: (news.results ?? []).map((article) => ({
        id: article.id,
        title: article.title,
        url: article.canonical_url,
        publishedAt: article.published_at,
        sourceName: article.source_name,
      })),
    },
    200,
    300,
  );
});

contentRoutes.get("/paths", async (c) => {
  const rows = await c.env.DB.prepare(
    "SELECT * FROM paths WHERE status IN ('reviewed','published') ORDER BY title",
  ).all();
  return json({ paths: (rows.results ?? []).map((row) => mapPath(row as Record<string, unknown>)) }, 200, 300);
});

contentRoutes.get("/paths/:slug", async (c) => {
  const slug = c.req.param("slug");
  const row = await c.env.DB.prepare("SELECT * FROM paths WHERE slug = ? OR id = ?")
    .bind(slug, slug)
    .first();
  if (!row) return notFound("Path not found");
  const record = row as Record<string, unknown>;

  const items = await c.env.DB.prepare(
    `SELECT pi.position, pi.optional, l.*
     FROM path_items pi JOIN lessons l ON l.id = pi.lesson_id
     WHERE pi.path_id = ? ORDER BY pi.position`,
  )
    .bind(record.id)
    .all();

  return json(
    {
      ...mapPath(record),
      items: (items.results ?? []).map((item) => ({
        position: item.position,
        optional: Boolean(item.optional),
        lesson: mapLesson(item as Record<string, unknown>),
      })),
    },
    200,
    300,
  );
});

// ── Questions ──────────────────────────────────────────────────────────────

contentRoutes.get("/questions", async (c) => {
  const url = new URL(c.req.url);
  const type = url.searchParams.get("type");
  const difficulty = url.searchParams.get("difficulty");
  const limit = parseLimit(url.searchParams.get("limit"), 20, 100);

  const where = ["status IN ('reviewed','published')"];
  const bindings: unknown[] = [];
  if (type) {
    where.push("type = ?");
    bindings.push(type);
  }
  if (difficulty) {
    where.push("difficulty = ?");
    bindings.push(difficulty);
  }

  const rows = await c.env.DB.prepare(
    `SELECT * FROM questions WHERE ${where.join(" AND ")} ORDER BY RANDOM() LIMIT ?`,
  )
    .bind(...bindings, limit)
    .all();
  return json({ questions: (rows.results ?? []).map((row) => mapQuestion(row as Record<string, unknown>)) }, 200, 0);
});

contentRoutes.get("/questions/:id", async (c) => {
  const row = await c.env.DB.prepare("SELECT * FROM questions WHERE id = ?")
    .bind(c.req.param("id"))
    .first();
  if (!row) return notFound("Question not found");
  return json(mapQuestion(row as Record<string, unknown>), 200, 300);
});

// ── Curriculum changelog ───────────────────────────────────────────────────

contentRoutes.get("/curriculum/changelog", async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT cu.*, l.title AS lesson_title
     FROM curriculum_updates cu
     LEFT JOIN lessons l ON l.id = cu.lesson_id
     ORDER BY cu.created_at DESC LIMIT 50`,
  ).all();
  return json({ updates: rows.results ?? [] }, 200, 60);
});

contentRoutes.get("/curriculum/freshness", async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT * FROM content_freshness_flags WHERE status = 'open' ORDER BY created_at DESC LIMIT 100`,
  ).all();
  return json({ flags: rows.results ?? [] }, 200, 60);
});
