import type { Env, IngestStats, SourceRecord } from "../types";
import { seedIfEmpty } from "../content/seed";
import { fetchSource } from "./fetch";
import {
  getDueSources,
  getSourceById,
  ingestSummary,
  insertArticles,
  recordFetch,
} from "./store";

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;

  async function worker(): Promise<void> {
    while (cursor < items.length) {
      const index = cursor++;
      const item = items[index];
      if (item === undefined) continue;
      results[index] = await fn(item);
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return results;
}

async function ingestSource(
  env: Env,
  source: SourceRecord,
): Promise<{ found: number; inserted: number; ok: boolean }> {
  const started = Date.now();
  const result = await fetchSource(source);

  if (result.notModified) {
    await recordFetch(env, source, {
      ok: true,
      status: 304,
      itemsFound: 0,
      itemsNew: 0,
      durationMs: Date.now() - started,
      etag: result.etag,
      lastModified: result.lastModified,
    });
    return { found: 0, inserted: 0, ok: true };
  }

  if (!result.ok) {
    await recordFetch(env, source, {
      ok: false,
      status: result.status,
      itemsFound: 0,
      itemsNew: 0,
      durationMs: Date.now() - started,
      error: result.error,
    });
    return { found: 0, inserted: 0, ok: false };
  }

  const inserted = await insertArticles(env, source, result.items);
  await recordFetch(env, source, {
    ok: true,
    status: result.status,
    itemsFound: result.items.length,
    itemsNew: inserted,
    durationMs: Date.now() - started,
    etag: result.etag,
    lastModified: result.lastModified,
  });

  return { found: result.items.length, inserted, ok: true };
}

export interface IngestionOptions {
  limit?: number;
  sourceIds?: string[];
  concurrency?: number;
}

export async function runIngestion(
  env: Env,
  options: IngestionOptions = {},
): Promise<IngestStats> {
  const started = Date.now();
  await seedIfEmpty(env);

  let sources: SourceRecord[];
  if (options.sourceIds?.length) {
    const resolved = await Promise.all(
      options.sourceIds.map((id) => getSourceById(env, id)),
    );
    sources = resolved.filter((source): source is SourceRecord => source !== null);
  } else {
    sources = await getDueSources(env, options.limit ?? 25);
  }

  const stats: IngestStats = {
    sourcesDue: sources.length,
    sourcesFetched: 0,
    sourcesFailed: 0,
    itemsFound: 0,
    itemsNew: 0,
    durationMs: 0,
  };

  const results = await mapLimit(sources, options.concurrency ?? 6, async (source) => {
    try {
      const result = await ingestSource(env, source);
      return { source, result };
    } catch (error) {
      await recordFetch(env, source, {
        ok: false,
        status: 0,
        itemsFound: 0,
        itemsNew: 0,
        durationMs: 0,
        error: error instanceof Error ? error.message : String(error),
      });
      return { source, result: { found: 0, inserted: 0, ok: false } };
    }
  });

  for (const { result } of results) {
    if (result.ok) stats.sourcesFetched++;
    else stats.sourcesFailed++;
    stats.itemsFound += result.found;
    stats.itemsNew += result.inserted;
  }

  stats.durationMs = Date.now() - started;
  await ingestSummary(env, stats);
  return stats;
}
