import { Hono } from "hono";
import type { Context } from "hono";
import type { Env } from "../types";
import { invalidateApiCache } from "../lib/cache";
import { isAdmin, json, unauthorized } from "../lib/http";
import { seedContent } from "../content/seed";
import { runIngestion } from "../ingest/ingest";
import { composeEdition, publishEdition } from "../curation/edition";
import {
  approveEditionDrafts,
  enrichEdition,
  listReviewQueue,
  reviewArticle,
} from "../ai/enrich";
import { runCurriculumUpdate } from "../scheduler";
import { runCompanyOfDay, runCurriculumSync } from "../content/continuous";

export const adminRoutes = new Hono<{ Bindings: Env }>();

const CACHE_PATHS = {
  all: [
    "/api/home",
    "/api/news",
    "/api/news/latest",
    "/api/editions",
    "/api/editions/latest",
    "/api/daily",
    "/api/companies",
    "/api/concepts",
    "/api/lessons",
    "/api/paths",
    "/api/questions",
    "/api/content/meta",
    "/api/search",
  ],
  news: ["/api/home", "/api/news", "/api/news/latest", "/api/search"],
  edition: ["/api/home", "/api/editions", "/api/editions/latest", "/api/daily"],
  content: [
    "/api/home",
    "/api/companies",
    "/api/concepts",
    "/api/lessons",
    "/api/paths",
    "/api/questions",
    "/api/content/meta",
    "/api/search",
  ],
} as const;

async function purge(c: Context<{ Bindings: Env }>, paths: readonly string[]): Promise<void> {
  await invalidateApiCache(new URL(c.req.url).origin, [...paths]);
}

adminRoutes.use("*", async (c, next) => {
  if (!isAdmin(c.req.raw, c.env)) return unauthorized();
  await next();
});

adminRoutes.post("/seed", async (c) => {
  const counts = await seedContent(c.env);
  await purge(c, CACHE_PATHS.all);
  return json({ ok: true, counts });
});

adminRoutes.post("/ingest", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as {
    limit?: number;
    sourceIds?: string[];
  };
  const stats = await runIngestion(c.env, {
    limit: body.limit,
    sourceIds: body.sourceIds,
  });
  await purge(c, CACHE_PATHS.news);
  return json({ ok: true, stats });
});

adminRoutes.post("/editions/:date/compose", async (c) => {
  const date = c.req.param("date");
  const result = await composeEdition(c.env, { date, publish: false });
  if (!result.draft) return json({ ok: false, reason: result.reason }, 422);
  return json({ ok: true, date, draft: result.draft });
});

adminRoutes.post("/editions/:date/publish", async (c) => {
  const date = c.req.param("date");
  const body = (await c.req.json().catch(() => ({}))) as { force?: boolean };
  const result = await publishEdition(c.env, date, { force: body.force === true });
  if (result.blocked) {
    return json(
      {
        ok: false,
        date,
        blocked: true,
        pending: result.pending,
        reason:
          result.reason ??
          `${result.pending} AI editorial draft(s) still need review. Approve or reject them, or pass {"force": true} in development.`,
      },
      409,
    );
  }
  if (result.ok) await purge(c, CACHE_PATHS.edition);
  return json({ ok: result.ok, date, pending: result.pending }, result.ok ? 200 : 404);
});

// ── Editorial enrichment and review ────────────────────────────────────────

adminRoutes.post("/editorial/enrich", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { date?: string; force?: boolean };
  const date = body.date ?? new Date().toISOString().slice(0, 10);
  const result = await enrichEdition(c.env, date, { force: body.force === true });
  await purge(c, CACHE_PATHS.news);
  return json({ ok: true, date, ...result });
});

adminRoutes.get("/editorial/queue", async (c) => {
  const status = c.req.query("status") ?? "pending";
  const limit = Number.parseInt(c.req.query("limit") ?? "50", 10) || 50;
  const items = await listReviewQueue(c.env, { status, limit });
  return json({ status, items, total: items.length }, 200, 0);
});

adminRoutes.post("/editorial/:id/approve", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as {
    whyItMatters?: string;
    keyTakeaways?: string[];
  };
  const ok = await reviewArticle(c.env, c.req.param("id"), "approve", body);
  if (!ok) return json({ ok: false, reason: "Article not found or has no draft" }, 404);
  await purge(c, CACHE_PATHS.news);
  return json({ ok: true, id: c.req.param("id"), status: "approved" });
});

adminRoutes.post("/editorial/:id/reject", async (c) => {
  const ok = await reviewArticle(c.env, c.req.param("id"), "reject");
  if (!ok) return json({ ok: false, reason: "Article not found" }, 404);
  await purge(c, CACHE_PATHS.news);
  return json({ ok: true, id: c.req.param("id"), status: "rejected" });
});

adminRoutes.post("/editorial/approve-edition", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { date?: string };
  const date = body.date ?? new Date().toISOString().slice(0, 10);
  const approved = await approveEditionDrafts(c.env, date);
  await purge(c, [...CACHE_PATHS.news, ...CACHE_PATHS.edition]);
  return json({ ok: true, date, approved });
});

adminRoutes.post("/curriculum/refresh", async (c) => {
  const result = await runCurriculumUpdate(c.env);
  await purge(c, CACHE_PATHS.content);
  return json({ ok: true, ...result });
});

adminRoutes.post("/content/sync", async (c) => {
  const result = await runCurriculumSync(c.env);
  await purge(c, CACHE_PATHS.content);
  return json({ ok: true, ...result });
});

adminRoutes.post("/content/company-of-day", async (c) => {
  const result = await runCompanyOfDay(c.env);
  await purge(c, CACHE_PATHS.content);
  return json({ ok: true, ...result });
});

adminRoutes.get("/content/sync-runs", async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT id, kind, summary, created_at FROM content_sync_runs
     ORDER BY created_at DESC LIMIT 100`,
  ).all();
  return json({ runs: rows.results ?? [] }, 200, 0);
});

adminRoutes.get("/sources", async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT id, name, adapter, tier, category, active, reputation,
            fetch_interval_minutes, last_fetched_at, last_success_at,
            last_error, error_count
     FROM sources ORDER BY active DESC, error_count DESC, name`,
  ).all();
  return json({ sources: rows.results ?? [] }, 200, 0);
});

adminRoutes.get("/health", async (c) => {
  const [articles, sources, failing, editions, flags, lastIngest, lastEditions] =
    await Promise.all([
      c.env.DB.prepare("SELECT COUNT(*) AS count FROM articles").first<{ count: number }>(),
      c.env.DB.prepare("SELECT COUNT(*) AS count FROM sources WHERE active = 1").first<{ count: number }>(),
      c.env.DB.prepare(
        "SELECT COUNT(*) AS count FROM sources WHERE active = 1 AND error_count > 0",
      ).first<{ count: number }>(),
      c.env.DB.prepare(
        "SELECT COUNT(*) AS count FROM editions WHERE status = 'published'",
      ).first<{ count: number }>(),
      c.env.DB.prepare(
        "SELECT COUNT(*) AS count FROM content_freshness_flags WHERE status = 'open'",
      ).first<{ count: number }>(),
      c.env.DB.prepare(
        "SELECT * FROM ingest_runs ORDER BY started_at DESC LIMIT 5",
      ).all(),
      c.env.DB.prepare(
        "SELECT date, status, title, published_at FROM editions ORDER BY date DESC LIMIT 5",
      ).all(),
    ]);

  return json(
    {
      ok: true,
      environment: c.env.ENVIRONMENT,
      counts: {
        articles: articles?.count ?? 0,
        activeSources: sources?.count ?? 0,
        failingSources: failing?.count ?? 0,
        publishedEditions: editions?.count ?? 0,
        openFreshnessFlags: flags?.count ?? 0,
      },
      lastIngest: lastIngest.results ?? [],
      lastEditions: lastEditions.results ?? [],
    },
    200,
    0,
  );
});
