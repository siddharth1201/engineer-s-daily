import { Hono } from "hono";
import type { Env } from "../types";
import { json, parseLimit } from "../lib/http";

export const searchRoutes = new Hono<{ Bindings: Env }>();

function ftsQuery(input: string): string {
  return input
    .replace(/["'()*:^-]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length > 0)
    .map((token) => `"${token}"*`)
    .join(" AND ");
}

searchRoutes.get("/", async (c) => {
  const url = new URL(c.req.url);
  const q = (url.searchParams.get("q") ?? "").trim();
  const limit = parseLimit(url.searchParams.get("limit"), 20, 50);
  const type = url.searchParams.get("type");

  if (q.length < 2) return json({ query: q, results: [], total: 0 }, 200, 0);

  const match = ftsQuery(q);
  if (match) {
    try {
      const typeFilter = type ? "AND type = ?" : "";
      const bindings: unknown[] = [match];
      if (type) bindings.push(type);
      bindings.push(limit);

      const rows = await c.env.DB.prepare(
        `SELECT id, type, entity_id, title, metadata,
                snippet(search_fts, 4, '<mark>', '</mark>', '…', 24) AS snippet
         FROM search_fts
         WHERE search_fts MATCH ? ${typeFilter}
         ORDER BY rank
         LIMIT ?`,
      )
        .bind(...bindings)
        .all();

      return json(
        {
          query: q,
          engine: "fts5",
          results: (rows.results ?? []).map((row) => {
            let metadata: Record<string, unknown> = {};
            try {
              metadata = JSON.parse(String(row.metadata ?? "{}")) as Record<string, unknown>;
            } catch {
              metadata = {};
            }
            return {
              id: row.entity_id,
              type: row.type,
              title: row.title,
              snippet: row.snippet,
              href: metadata.href ?? metadata.url ?? null,
            };
          }),
          total: rows.results?.length ?? 0,
        },
        200,
        30,
      );
    } catch {
      // Fall through to LIKE search if FTS is unavailable.
    }
  }

  const rows = await c.env.DB.prepare(
    `SELECT id, type, entity_id, title, body, metadata_json
     FROM search_documents
     WHERE title LIKE ? OR body LIKE ?
     ORDER BY updated_at DESC LIMIT ?`,
  )
    .bind(`%${q}%`, `%${q}%`, limit)
    .all();

  return json(
    {
      query: q,
      engine: "like",
      results: (rows.results ?? []).map((row) => {
        let metadata: Record<string, unknown> = {};
        try {
          metadata = JSON.parse(String(row.metadata_json ?? "{}")) as Record<string, unknown>;
        } catch {
          metadata = {};
        }
        return {
          id: row.entity_id,
          type: row.type,
          title: row.title,
          snippet: String(row.body ?? "").slice(0, 160),
          href: metadata.href ?? metadata.url ?? null,
        };
      }),
      total: rows.results?.length ?? 0,
    },
    200,
    30,
  );
});
