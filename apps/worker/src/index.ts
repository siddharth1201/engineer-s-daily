import { Hono } from "hono";
import { cors } from "hono/cors";
import type { Env } from "./types";
import { CORS_HEADERS, json, noStore } from "./lib/http";
import { cacheKeyFor, isCacheableRequest, responseCacheSeconds } from "./lib/cache";
import { newsRoutes } from "./routes/news";
import { editionRoutes } from "./routes/editions";
import { contentRoutes } from "./routes/content";
import { searchRoutes } from "./routes/search";
import { adminRoutes } from "./routes/admin";
import { compatRoutes } from "./routes/compat";
import { homeRoutes } from "./routes/home";
import { runScheduled } from "./scheduler";

const app = new Hono<{ Bindings: Env }>();

app.use(
  "*",
  cors({
    origin: "*",
    allowMethods: ["GET", "POST", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization"],
    maxAge: 86400,
  }),
);

app.use("/api/*", async (c, next) => {
  if (!isCacheableRequest(c.req.raw)) {
    await next();
    c.header("X-Cache", "BYPASS");
    return;
  }

  const cache = typeof caches !== "undefined" ? caches.default : undefined;
  if (!cache) {
    await next();
    return;
  }

  const key = cacheKeyFor(c.req.raw);
  let cached: Response | undefined;
  try {
    cached = await cache.match(key);
  } catch {
    await next();
    return;
  }

  if (cached) {
    const headers = new Headers(cached.headers);
    headers.set("X-Cache", "HIT");
    return new Response(cached.body, {
      status: cached.status,
      statusText: cached.statusText,
      headers,
    });
  }

  await next();
  c.header("X-Cache", "MISS");

  const ttl = responseCacheSeconds(c.res);
  if (ttl <= 0 || c.res.status !== 200 || c.res.headers.has("Set-Cookie")) return;

  const cacheResponse = c.res.clone();
  cacheResponse.headers.set("X-Cache", "MISS");
  const put = cache.put(key, cacheResponse);
  try {
    c.executionCtx.waitUntil(put);
  } catch {
    await put;
  }
});

app.get("/", (c) =>
  json(
    {
      name: "Engineer Daily API",
      version: "v1",
      endpoints: [
        "/api/home",
        "/api/editions/latest",
        "/api/news",
        "/api/news/latest",
        "/api/companies",
        "/api/concepts",
        "/api/lessons",
        "/api/paths",
        "/api/questions",
        "/api/search?q=",
      ],
    },
    200,
    3600,
  ),
);

app.get("/api/health", (c) => json({ ok: true, environment: c.env.ENVIRONMENT }, 200, 0));

app.get("/api/content/meta", async (c) => {
  // Live counts reflect both Git-seeded records and the continuously added
  // curriculum content, so the UI never reports stale library sizes.
  const [sources, companies, concepts, questions, lessons, paths] = await Promise.all([
    c.env.DB.prepare("SELECT COUNT(*) AS n FROM sources WHERE active = 1").first<{ n: number }>(),
    c.env.DB.prepare("SELECT COUNT(*) AS n FROM companies").first<{ n: number }>(),
    c.env.DB.prepare("SELECT COUNT(*) AS n FROM concepts").first<{ n: number }>(),
    c.env.DB.prepare("SELECT COUNT(*) AS n FROM questions").first<{ n: number }>(),
    c.env.DB.prepare("SELECT COUNT(*) AS n FROM lessons").first<{ n: number }>(),
    c.env.DB.prepare("SELECT COUNT(*) AS n FROM paths").first<{ n: number }>(),
  ]);
  return json(
    {
      counts: {
        sources: sources?.n ?? 0,
        companies: companies?.n ?? 0,
        concepts: concepts?.n ?? 0,
        questions: questions?.n ?? 0,
        lessons: lessons?.n ?? 0,
        paths: paths?.n ?? 0,
      },
    },
    200,
    3600,
  );
});

app.route("/api/home", homeRoutes);
app.route("/api/news", newsRoutes);
app.route("/api/editions", editionRoutes);
app.route("/api/search", searchRoutes);
app.route("/api/admin", adminRoutes);
app.route("/api", compatRoutes);
app.route("/api", contentRoutes);

app.notFound((c) => noStore({ error: "Not found" }, 404));

app.onError((error, c) => {
  console.error("Unhandled API error", error);
  return noStore(
    {
      error: "Internal error",
      message: c.env.ENVIRONMENT === "production" ? undefined : String(error),
    },
    500,
  );
});

export default {
  fetch: app.fetch,
  async scheduled(controller: ScheduledController, env: Env): Promise<void> {
    try {
      await runScheduled(env, controller.cron);
    } catch (error) {
      console.error(`Scheduled run failed for cron ${controller.cron}`, error);
      throw error;
    }
  },
} satisfies ExportedHandler<Env>;

export { app, CORS_HEADERS };
