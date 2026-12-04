import { Hono } from "hono";
import type { Env } from "../types";
import { hoursAgo } from "../lib/date";
import { json, notFound, parseLimit } from "../lib/http";
import { mapArticle } from "../lib/map";
import { getArticle, getCluster, listArticles, recentArticles } from "../ingest/store";
import { REPO_SOURCE_IDS } from "../lib/sources";

export const newsRoutes = new Hono<{ Bindings: Env }>();

newsRoutes.get("/", async (c) => {
  const url = new URL(c.req.url);
  const sourceId = url.searchParams.get("source") ?? undefined;
  const { articles, total } = await listArticles(c.env, {
    category: url.searchParams.get("category") ?? undefined,
    domain: url.searchParams.get("domain") ?? undefined,
    impact: url.searchParams.get("impact") ?? undefined,
    sourceId,
    // Repos live on their own surface; keep them out of the general feed
    // unless a caller asks for that source explicitly.
    excludeSourceIds: sourceId ? undefined : REPO_SOURCE_IDS,
    q: url.searchParams.get("q") ?? undefined,
    since: url.searchParams.get("since") ?? undefined,
    limit: parseLimit(url.searchParams.get("limit"), 20),
    offset: Number.parseInt(url.searchParams.get("offset") ?? "0", 10) || 0,
  });
  return json({ articles: articles.map(mapArticle), total });
});

newsRoutes.get("/latest", async (c) => {
  const url = new URL(c.req.url);
  const category = url.searchParams.get("category") ?? undefined;
  const limit = parseLimit(url.searchParams.get("limit"), 12, 50);
  const rows = await recentArticles(c.env, {
    category,
    since: hoursAgo(72),
    limit,
  });
  return json({ articles: rows.map(mapArticle) }, 200, 60);
});

newsRoutes.get("/clusters/:id", async (c) => {
  const id = c.req.param("id");
  const rows = await getCluster(c.env, id);
  if (rows.length === 0) return notFound("Cluster not found");
  const [primary, ...coverage] = rows;
  return json({
    clusterId: id,
    primary: primary ? mapArticle(primary) : null,
    coverage: coverage.map(mapArticle),
    count: rows.length,
  });
});

newsRoutes.get("/:id", async (c) => {
  const row = await getArticle(c.env, c.req.param("id"));
  if (!row) return notFound("Article not found");
  return json(mapArticle(row));
});
