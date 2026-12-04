import { Hono } from "hono";
import type { Env } from "../types";
import { json, notFound, parseLimit } from "../lib/http";
import { getEdition, getLatestEdition } from "../curation/edition";

export const editionRoutes = new Hono<{ Bindings: Env }>();

editionRoutes.get("/latest", async (c) => {
  const includeDrafts = new URL(c.req.url).searchParams.get("draft") === "1";
  const edition = await getLatestEdition(c.env, { includeDrafts });
  if (!edition) return notFound("No edition published yet");
  return json(edition, 200, 60);
});

editionRoutes.get("/", async (c) => {
  const url = new URL(c.req.url);
  const limit = parseLimit(url.searchParams.get("limit"), 20, 60);
  const offset = Number.parseInt(url.searchParams.get("offset") ?? "0", 10) || 0;
  const result = await c.env.DB.prepare(
    `SELECT id, date, status, title, published_at
     FROM editions
     WHERE status = 'published'
     ORDER BY date DESC
     LIMIT ? OFFSET ?`,
  )
    .bind(limit, offset)
    .all();
  const count = await c.env.DB.prepare(
    "SELECT COUNT(*) AS count FROM editions WHERE status = 'published'",
  ).first<{ count: number }>();
  return json({ editions: result.results ?? [], total: count?.count ?? 0 });
});

editionRoutes.get("/:date/sections/:section", async (c) => {
  const date = c.req.param("date");
  const section = c.req.param("section");
  const edition = (await getEdition(c.env, date)) as
    | { id: string; items: { section_key: string }[] }
    | null;
  if (!edition) return notFound("Edition not found");

  const items = await c.env.DB.prepare(
    `SELECT * FROM edition_items
     WHERE edition_id = ? AND (section_key = ? OR section_key LIKE ?)
     ORDER BY section_key, position`,
  )
    .bind(edition.id, section, `${section}.%`)
    .all();
  return json({ date, section, items: items.results ?? [] });
});

editionRoutes.get("/:date", async (c) => {
  const edition = await getEdition(c.env, c.req.param("date"));
  if (!edition) return notFound("Edition not found");
  return json(edition);
});
