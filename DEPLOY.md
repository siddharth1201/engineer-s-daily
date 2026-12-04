# Deployment guide

Production topology:

| Piece | Hostname | Notes |
|---|---|---|
| API (Cloudflare Worker) | `https://engineer-daily-api.openappworld.com` | Custom Domain declared in `apps/worker/wrangler.toml` |
| Web (Cloudflare Pages) | `https://engineer-daily.openappworld.com` | Pages project `engineer-daily` |
| Database | D1 `engineer-daily` | Bound as `DB` |

Both hostnames live in the `openappworld.com` zone on Cloudflare.

## 1. Prerequisites

- A Cloudflare account with the `openappworld.com` zone active
- Wrangler logged in: `npx wrangler login`
- Node 22+ and npm 10+

All commands below run from the repo root.

## 2. Create and migrate D1

The production database already exists. To recreate it from scratch:

```bash
npx wrangler d1 create engineer-daily
```

Copy the returned `database_id` into `apps/worker/wrangler.toml` under
`[[d1_databases]]`, then apply the schema:

```bash
npx wrangler d1 migrations apply DB --remote --config apps/worker/wrangler.toml
```

Local equivalent:

```bash
npm run db:migrate:local
```

> `wrangler d1` needs `--config apps/worker/wrangler.toml` when run from the
> repo root, otherwise it cannot find the database binding.

## 3. Configure secrets

Set these with `npx wrangler secret put NAME` (or put them in `.dev.vars` for
local work):

| Secret | Purpose |
|---|---|
| `ADMIN_TOKEN` | Required in production; every `/api/admin/*` call needs `Authorization: Bearer <token>`. |
| `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` | Optional. The Worker already binds Workers AI (`[ai]` in `wrangler.toml`) and uses `@cf/meta/llama-3.3-70b-instruct-fp8-fast` by default, so no key is needed. These keys switch to an external provider. Without any provider the deterministic fallback is used. |

`ENVIRONMENT` is `production` in `wrangler.toml`. In production the daily
edition stops at a draft until a human approves it. Set `AUTO_PUBLISH=true`
only if you intentionally want automatic publishing.

## 4. Seed Git content

```bash
npm run content:build
curl -X POST https://engineer-daily-api.openappworld.com/api/admin/seed \
  -H "Authorization: Bearer $ADMIN_TOKEN"
```

`seed` upserts sources, companies, concepts, questions, lessons, paths, their
join tables, and the search index. It is safe to re-run.

## 5. Deploy

```bash
npm run deploy
```

This runs, in order:

1. `content:build` — regenerate `packages/content/generated/*.json`
2. `astro build` for the web app
3. `wrangler deploy` for the Worker, which also creates the
   `engineer-daily-api.openappworld.com` Custom Domain (DNS + certificate)
4. `wrangler pages deploy dist` to the existing `engineer-daily` Pages project

The Pages custom domain is already attached, so new deployments go live on
`engineer-daily.openappworld.com` automatically.

## 6. Verify

```bash
curl https://engineer-daily-api.openappworld.com/api/health
curl https://engineer-daily-api.openappworld.com/api/content/meta
curl https://engineer-daily-api.openappworld.com/api/editions/latest
curl -I https://engineer-daily.openappworld.com/
```

A fresh deployment has no published edition until curation runs **and** the
draft is approved (`AUTO_PUBLISH=true` skips approval). To create one
immediately:

```bash
curl -X POST https://engineer-daily-api.openappworld.com/api/admin/ingest \
  -H "Authorization: Bearer $ADMIN_TOKEN"
curl -X POST https://engineer-daily-api.openappworld.com/api/admin/editions/$(date -u +%F)/compose \
  -H "Authorization: Bearer $ADMIN_TOKEN"
curl -X POST https://engineer-daily-api.openappworld.com/api/admin/editorial/approve-edition \
  -H "Authorization: Bearer $ADMIN_TOKEN"
curl -X POST https://engineer-daily-api.openappworld.com/api/admin/editions/$(date -u +%F)/publish \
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

- `apps/worker/wrangler.toml` — bindings, cron triggers, Custom Domain, vars
- `apps/worker/migrations/` — D1 schema
- `apps/worker/src/scheduler.ts` — cron dispatch
- `apps/worker/src/content/seed.ts` — Git content → D1
- `apps/worker/src/content/continuous.ts` — AI curriculum sync + company of the day
- `apps/web/astro.config.mjs` — web adapter and site URL
- `apps/web/src/lib/api.ts` — API base URL (production default)
- `content/` — Git-backed source of truth
- `packages/content/generated/` — build artifacts imported by the Worker

## Troubleshooting

- **`api.` returns HTTP 200 but HTTPS handshake fails:** the Custom Domain
  certificate is still provisioning. Wait a few minutes and retry; no action
  needed.
- **`*.workers.dev` returns 404:** expected. Declaring a route/custom domain
  disables the workers.dev address by default. Use the `api.` hostname.
- **Empty `/api/concepts`:** seeding was not run. Run `POST /api/admin/seed`.
- **Empty `/api/editions/latest`:** curation has not run, or the edition is
  still a draft awaiting approval.
- **401 on admin routes:** send `Authorization: Bearer <ADMIN_TOKEN>`.
- **Curriculum sync adds nothing:** `content_sync_files` rows have all been
  processed, or today's one-per-kind AI quota is used. New files appear when
  the upstream repos change; add another source group in
  `content/curriculum-sources.yaml`.
- **`Too many API requests by single Worker invocation`:** the free D1 limit is
  50 queries per invocation. Ingestion writes one source per `DB.batch()` and
  caps a run at `INGEST_MAX_SOURCES` (default 20). Keep cron `limit` values at
  or below that. Upgrade to Workers Paid (1,000 queries) only if you raise it.
- **`api.engineer-daily.openappworld.com` fails TLS:** use
  `engineer-daily-api.openappworld.com` instead. Free Universal SSL covers
  `*.openappworld.com`, not second-level subdomains.
- **AI drafts are `heuristic`:** check the `[ai]` binding in
  `apps/worker/wrangler.toml`, the `EDITORIAL_MODEL` name in the Workers AI
  catalog (`npx wrangler ai models list`), and Worker logs for provider errors.
- **Web shows no data:** confirm `apps/web/src/lib/api.ts` points at the
  deployed API and that the deployment was built after any change to
  `PUBLIC_API_URL`.
