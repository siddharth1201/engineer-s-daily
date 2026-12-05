import type { Env } from "../types";

export const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Expose-Headers": "X-Cache",
};

export function json(data: unknown, status = 200, cacheSeconds = 60): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": `public, max-age=${cacheSeconds}`,
      ...CORS_HEADERS,
    },
  });
}

export function noStore(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...CORS_HEADERS,
    },
  });
}

export function badRequest(message: string): Response {
  return noStore({ error: message }, 400);
}

export function notFound(message = "Not found"): Response {
  return noStore({ error: message }, 404);
}

export function unauthorized(): Response {
  return noStore({ error: "Unauthorized" }, 401);
}

export function isAdmin(request: Request, env: Env): boolean {
  if (!env.ADMIN_TOKEN) return env.ENVIRONMENT !== "production";
  const header = request.headers.get("Authorization") ?? "";
  return header === `Bearer ${env.ADMIN_TOKEN}`;
}

export function parseLimit(value: string | null, fallback = 20, max = 100): number {
  const parsed = Number.parseInt(value ?? "", 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(parsed, max);
}
