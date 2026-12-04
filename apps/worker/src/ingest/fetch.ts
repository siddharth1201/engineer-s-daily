import type { FetchResult, SourceRecord } from "../types";
import { parseBody } from "./adapters";

const USER_AGENT =
  "EngineerDailyBot/1.0 (+https://engineerdaily.app; news aggregation; contact@engineerdaily.app)";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function headersFor(source: SourceRecord): Headers {
  const headers = new Headers({
    "User-Agent": USER_AGENT,
    Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, application/json, text/html;q=0.8, */*;q=0.5",
  });
  if (source.etag) headers.set("If-None-Match", source.etag);
  if (source.last_modified) headers.set("If-Modified-Since", source.last_modified);
  if (source.headers_json) {
    try {
      const extra = JSON.parse(source.headers_json) as Record<string, string>;
      for (const [key, value] of Object.entries(extra)) headers.set(key, value);
    } catch {
      // Ignore malformed custom headers.
    }
  }
  return headers;
}

async function attempt(source: SourceRecord, timeoutMs: number): Promise<FetchResult> {
  const url = source.feed_url ?? source.homepage;
  if (!url) {
    return { ok: false, status: 0, items: [], error: "source has no URL" };
  }

  let response: Response;
  try {
    response = await fetch(url, {
      headers: headersFor(source),
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
      cf: { cacheEverything: false },
    });
  } catch (error) {
    return {
      ok: false,
      status: 0,
      items: [],
      error: error instanceof Error ? error.message : String(error),
    };
  }

  if (response.status === 304) {
    return {
      ok: true,
      status: 304,
      items: [],
      notModified: true,
      etag: source.etag ?? undefined,
      lastModified: source.last_modified ?? undefined,
    };
  }

  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      items: [],
      error: `HTTP ${response.status}`,
    };
  }

  const body = await response.text();
  let items = [];
  try {
    items = parseBody(source, body);
  } catch (error) {
    return {
      ok: false,
      status: response.status,
      items: [],
      error: `parse error: ${error instanceof Error ? error.message : String(error)}`,
    };
  }

  return {
    ok: true,
    status: response.status,
    items,
    etag: response.headers.get("ETag") ?? undefined,
    lastModified: response.headers.get("Last-Modified") ?? undefined,
  };
}

export async function fetchSource(
  source: SourceRecord,
  options: { timeoutMs?: number; retries?: number } = {},
): Promise<FetchResult> {
  const timeoutMs = options.timeoutMs ?? 15_000;
  const retries = options.retries ?? 1;

  let last: FetchResult = { ok: false, status: 0, items: [], error: "not attempted" };
  for (let i = 0; i <= retries; i++) {
    last = await attempt(source, timeoutMs);
    if (last.ok) return last;
    if (last.status === 404 || last.status === 410) return last;
    if (i < retries) await sleep(500 * (i + 1));
  }
  return last;
}
