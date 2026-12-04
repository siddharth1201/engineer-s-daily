import { Hono } from "hono";
import { cors } from "hono/cors";
import type { Env } from "./types";
import { CORS_HEADERS, json, noStore } from "./lib/http";
import { newsRoutes } from "./routes/news";
import { editionRoutes } from "./routes/editions";
import { contentRoutes } from "./routes/content";
import { searchRoutes } from "./routes/search";
import { adminRoutes } from "./routes/admin";
import { compatRoutes } from "./routes/compat";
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

app.get("/", (c) =>
  json(
    {
      name: "Engineer Daily API",
      version: "v1",
      endpoints: [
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
