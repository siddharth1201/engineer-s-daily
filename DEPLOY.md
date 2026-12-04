# Deployment guide

Current architecture: **Cloudflare Worker + D1 + Astro on Pages**. The older
KV-based instructions were removed because the store is now D1 and the cron
URLs no longer exist.

## 1. Prerequisites

- A Cloudflare account (free tier is enough)
- Wrangler logged in: `npx wrangler login`
- Node 22+ and npm 10+

All commands below run from the repo root (`D:\Projects\engineer'sday` in this
workspace).

## 2. Create and migrate D1

```bash
npx wrangler d1 create engineer-daily
```

Copy the returned `database_id` into `apps/worker/wrangler.toml` under
`[[d1_databases]]`, replacing the placeholder
`00000000-0000-0000-0000-000000000000`.

Apply the schema:

```bash
npm run db:migrate:remote
```

Local equivalent (uses `.wrangler/state/v3/d1`):

```bash
npm run db:migrate:local
```

## 3. Configure secrets

Set these with `npx wrangler secret put NAME` (or put them in `.dev.vars` for
local work):

| Secret | Purpose |
|---|---|
| `ADMIN_TOKEN` | Protects `/api/admin/*`. Strongly recommended in production. |
| `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` | Optional; enables AI editorial and company profiles. Without these the deterministic fallback is used. |

`ENVIRONMENT` is already `production` in `wrangler.toml`. In production the
daily edition stops at a draft until a human approves it. Set
`AUTO_PUBLISH=true` only if you intentionally want automatic publishing.

## 4. Seed Git content

Build the generated artifacts and upsert them into D1:

```bash
npm run content:build
curl -X POST https://<worker>/api/admin/seed \
  -H "Authorization: Bearer $ADMIN_TOKEN"
```

`seed` upserts sources, companies, concepts, questions, lessons, paths, their
join tables, and the search index. It is safe to re-run.

## 5. Deploy

```bash
npm run deploy
```

This runs `content:build`, deploys the worker, then deploys the web build to
Pages. The first `wrangler pages deploy` creates the Pages project.

## 6. Verify

```bash
curl https://<worker>/api/content/meta
curl https://<worker>/api/concepts
curl https://<worker>/api/editions/latest
```

A fresh deployment has no published edition until the 05:30 UTC curation cron
runs **and** the draft is approved (`AUTO_PUBLISH=true` skips approval). To
create one immediately:

```bash
curl -X POST https://<worker>/api/admin/ingest \
  -H "Authorization: Bearer $ADMIN_TOKEN"
curl -X POST https://<worker>/api/admin/editions/$(date -u +%F)/compose \
  -H "Authorization: Bearer $ADMIN_TOKEN"
curl -X POST https://<worker>/api/admin/editions/$(date -u +%F)/publish \
  -H "Authorization: Bearer $ADMIN_TOKEN"
```

## Cron schedule

From `apps/worker/wrangler.toml`:

| Cron | Work |
|---|---|
| `*/15 * * * *` | Fetch due sources; check external curriculum backlog (AI writes at most one concept/question/lesson per day) |
| `0 * * * *` | Wider ingestion + curriculum sync |
| `0 */6 * * *` | Widest ingestion + curriculum sync |
| `30 5 * * *` | Compose draft edition + AI enrichment |
| `0 6 * * *` | Link news to lessons, flag stale lessons, generate one company profile |

There are **no** `/_cron/hourly` or `/_cron/daily` HTTP endpoints. Use the
admin POST endpoints above. In local development, Wrangler exposes
`GET /cdn-cgi/handler/scheduled` to fire a cron event manually.

## Key files

- `apps/worker/wrangler.toml` — bindings, crons, vars
- `apps/worker/migrations/` — D1 schema
- `apps/worker/src/scheduler.ts` — cron dispatch
- `apps/worker/src/content/seed.ts` — Git content → D1
- `apps/worker/src/content/continuous.ts` — external curriculum sync + company of the day
- `apps/web/astro.config.mjs` — web adapter and dev proxy
- `content/` — Git-backed source of truth
- `packages/content/generated/` — build artifacts imported by the worker

## Troubleshooting

- **Empty `/api/concepts`:** seeding was not run. Run `POST /api/admin/seed`.
- **Empty `/api/editions/latest`:** curation has not run, or the edition is still a draft awaiting approval.
- **401 on admin routes:** `ADMIN_TOKEN` is set in production and the request is missing the bearer token.
- **Curriculum sync adds nothing:** `content_sync_files` rows have all been processed. New files appear when the upstream repos change, or add another source group in `content/curriculum-sources.yaml`.
- **Web cannot reach the API:** confirm `SITE_URL` and that the Worker is deployed; locally, the Astro dev proxy targets port 8788.
