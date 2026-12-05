/**
 * Edge-cache helpers for the public API.
 *
 * Public GET responses are cached at the Cloudflare edge with the Cache API.
 * The TTL comes from the response's own `Cache-Control` header, so each route
 * keeps control over freshness. Admin, health, authenticated, and draft-preview
 * requests always bypass the cache.
 */

const API_PREFIX = "/api/";

export function isCacheableRequest(request: Request): boolean {
  if (request.method !== "GET") return false;
  if (request.headers.has("Authorization")) return false;

  const requestCacheControl = request.headers.get("Cache-Control") ?? "";
  if (/no-cache|no-store/i.test(requestCacheControl)) return false;

  const url = new URL(request.url);
  if (!url.pathname.startsWith(API_PREFIX)) return false;
  if (url.pathname === "/api/health") return false;
  if (url.pathname === "/api/admin" || url.pathname.startsWith("/api/admin/")) return false;
  if (url.searchParams.get("draft") === "1") return false;

  return true;
}

export function responseCacheSeconds(response: Response): number {
  const cacheControl = response.headers.get("Cache-Control") ?? "";
  if (!cacheControl || /no-store/i.test(cacheControl) || !/public/i.test(cacheControl)) {
    return 0;
  }

  const match = /(?:^|,)\s*(?:s-maxage|max-age)=(\d+)/i.exec(cacheControl);
  if (!match) return 0;

  const seconds = Number.parseInt(match[1] ?? "0", 10);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
}

export function cacheKeyFor(request: Request): Request {
  return new Request(new URL(request.url).toString(), { method: "GET" });
}

/**
 * Best-effort purge in the current edge location. Other locations expire by
 * TTL; this keeps an admin action visible immediately in the common case.
 */
export async function invalidateApiCache(origin: string, paths: string[]): Promise<void> {
  if (typeof caches === "undefined") return;

  const cache = caches.default;
  await Promise.all(
    paths.map((path) =>
      cache.delete(new Request(new URL(path, origin).toString(), { method: "GET" })),
    ),
  );
}
