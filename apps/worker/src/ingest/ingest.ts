import type { Env, IngestStats, SourceRecord } from "../types";
import { seedIfEmpty } from "../content/seed";
import { fetchSource } from "./fetch";
import {
  getDueSources,
  getSourceById,
  ingestSummary,
  saveSourceResult,
} from "./store";

/** Free-plan invocations are limited to 50 D1 queries and 50 subrequests, so
 *  a single run must stay well below that. One fetch per source is one
 *  subrequest and one batch write is one D1 query. */
export const DEFAULT_MAX_SOURCES_PER_RUN = 20;

function maxSourcesPerRun(env: Env): number {
  const configured = Number.parseInt(env.INGEST_MAX_SOURCES ?? "", 10);
  const value = Number.isFinite(configured) && configured > 0
    ? configured
    : DEFAULT_MAX_SOURCES_PER_RUN;
  return Math.min(Math.max(value, 1), 40);
}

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
    await saveSourceResult(env, source, {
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
    await saveSourceResult(env, source, {
      ok: false,
      status: result.status,
      itemsFound: 0,
      itemsNew: 0,
      durationMs: Date.now() - started,
      error: result.error,
    });
    return { found: 0, inserted: 0, ok: false };
  }

  const inserted = await saveSourceResult(
    env,
    source,
    {
      ok: true,
      status: result.status,
      itemsFound: result.items.length,
      itemsNew: 0,
      durationMs: Date.now() - started,
      etag: result.etag,
      lastModified: result.lastModified,
    },
    result.items,
  );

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
    sources = await getDueSources(env, options.limit ?? 20);
  }

  // Never process more sources than the invocation budget allows, regardless
  // of what an admin request or cron entry asked for.
  sources = sources.slice(0, maxSourcesPerRun(env));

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
      await saveSourceResult(env, source, {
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
