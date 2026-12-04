# Engineer Daily

A daily learning OS for engineers. One edition, led by AI news, followed by
systems thinking, a company, a concept, and an interview drill. Everything is
sourced, deduplicated, and stored in Cloudflare D1.

## Stack

| Layer | Tech |
|---|---|
| Backend | Cloudflare Worker (Hono, TypeScript) |
| Storage | Cloudflare D1 (SQLite), FTS5 search |
| Cron | Cloudflare Cron Triggers |
| Frontend | Astro 5 + React islands, deployed to Cloudflare Pages |
| Content | Git-backed YAML/JSON/Markdown, Zod-validated at build time |

## Project structure

```
engineer-daily/
├── apps/
│   ├── worker/
│   │   ├── src/
│   │   │   ├── index.ts            # API router
│   │   │   ├── scheduler.ts        # Cron dispatch + daily curation + curriculum refresh
│   │   │   ├── ingest/             # Source adapters, fetch, canonicalise, D1 store
│   │   │   ├── curation/           # Ranking, clustering, edition composition
│   │   │   ├── ai/                 # Editorial enrichment + shared text generation
│   │   │   ├── content/            # Git content registry, seeding, continuous sync
│   │   │   ├── routes/             # Public API + admin API
│   │   │   └── lib/                # hash, date, http, map helpers
│   │   ├── migrations/             # D1 schema migrations (0001…0004)
│   │   └── wrangler.toml
│   └── web/
│       ├── src/pages/              # Astro routes
│       ├── src/components/         # Astro + React islands
│       ├── src/styles/global.css   # Semantic tone system
│       └── public/                 # manifest.webmanifest, sw.js, icons
├── content/                        # Source of truth (Git-backed)
│   ├── sources/{ai,engineering}.yaml
│   ├── companies.json
│   ├── concepts.json
│   ├── questions.json
│   ├── lessons/*.md
│   ├── paths/*.yaml
│   ├── curriculum-sources.yaml     # External, openly licensed curriculum repos
│   └── company-candidates.yaml     # Global daily company queue
└── packages/content/               # Zod schemas, loaders, build to generated/*.json
```

## How it works

**Ingestion** — three crons fetch due sources at increasing breadth:
`*/15 * * * *`, `0 * * * *`, and `0 */6 * * *`. Each run canonicalises URLs,
deduplicates by URL hash (`INSERT OR IGNORE`), updates changed articles, and
appends fetch-log and run rows. Repo-sourced items are excluded from the news
feed and surfaced at `/repos`.

Each invocation is capped at 20 sources (`INGEST_MAX_SOURCES`) and writes all of
a source's article upserts, search-index rows, fetch log, and source state in a
single `DB.batch()`. Cloudflare's free plan allows 50 D1 queries per invocation,
so this keeps ingestion at roughly one query per source instead of several per
article.

**Continuous curriculum content** — every ingestion run also calls
`runCurriculumSync`. It lists files from the external repos in
`content/curriculum-sources.yaml`, then **AI writes one original concept, one
question, one lesson, and one company profile per day** using those files only
as reference (never copying them). Each generated item is validated with the
shared Zod schemas and inserted into D1 with an attribution link back to the
source. The one-per-kind-per-day cap keeps usage inside typical free-tier
limits; without an AI provider configured, a deterministic fallback fills the
slot. State in `content_sync_files` prevents reprocessing. Existing Git-seeded
records are never overwritten (`INSERT OR IGNORE`).

The two configured sources are both CC BY 4.0:
- `donnemartin/system-design-primer`
- `design-gurus/grokking-system-design` (official free companion)

**Company of the day** — the `0 6 * * *` cron generates one company profile per
day from `content/company-candidates.yaml`, including companies from China,
India, Southeast Asia, Korea, Japan, Europe, and Latin America. The profile's
centrepiece is an original "how this company makes money" section. With an AI
provider configured it is generated; otherwise a deterministic fallback is
used. Auto-added, no review gate.

**Daily edition** — `30 5 * * *` composes an edition for the date, enriches its
articles with "Why it matters" and takeaways, then (in development or with
`AUTO_PUBLISH=true`) approves and publishes. In production it stops at a draft
and waits for human review.

**Living curriculum** — the same `0 6 * * *` cron links recent news to lessons,
flags stale lessons, and records a changelog entry.

**User progress** — streak, saves, follows, and read history live in
`localStorage` (`ed:progress.v2`). No account required.

## Local development

Requires Node 22+ and npm 10+.

```bash
npm install
npm run content:build          # regenerate packages/content/generated/*.json
npm run db:migrate:local       # apply D1 migrations to the local database
npm run dev                    # worker on :8788, web on :4321
```

Cron triggers do not fire automatically in local development. Trigger them via
the admin API (no token needed when `ADMIN_TOKEN` is unset in development):

```bash
curl -X POST http://127.0.0.1:8788/api/admin/seed
curl -X POST http://127.0.0.1:8788/api/admin/ingest
curl -X POST http://127.0.0.1:8788/api/admin/content/sync
curl -X POST http://127.0.0.1:8788/api/admin/content/company-of-day
curl -X POST http://127.0.0.1:8788/api/admin/editions/2026-12-03/compose
curl -X POST http://127.0.0.1:8788/api/admin/editions/2026-12-03/publish
```

Open `http://localhost:4321`.

## Deployment

1. Log in: `npx wrangler login`.
2. Create the D1 database once and put its ID in `apps/worker/wrangler.toml`:

   ```bash
   npx wrangler d1 create engineer-daily
   npx wrangler d1 migrations apply DB --remote --config apps/worker/wrangler.toml
   ```

3. Set the admin token (and any AI provider key):

   ```bash
   npx wrangler secret put ADMIN_TOKEN
   ```

4. Seed Git content into D1:

   ```bash
   curl -X POST https://engineer-daily-api.openappworld.com/api/admin/seed \
     -H "Authorization: Bearer $ADMIN_TOKEN"
   ```

5. Deploy:

   ```bash
   npm run deploy
   ```

   This runs `content:build`, builds the web app, deploys the Worker (which
   creates the `engineer-daily-api.openappworld.com` Custom Domain), then
   deploys the web build to the `engineer-daily` Pages project.

6. Verify `GET /api/content/meta` and `GET /api/editions/latest`. Remember that
   in production the first edition is a draft until approved, unless
   `AUTO_PUBLISH=true`.

The `KV` binding in `wrangler.toml` is currently unused; D1 is the store.

## API reference

| Endpoint | Description |
|---|---|
| `GET /api/news`, `/api/news/:id` | Deduplicated article feed |
| `GET /api/repos` | GitHub trending entries, separate from news |
| `GET /api/editions`, `/api/editions/latest`, `/api/editions/:date` | Daily editions |
| `GET /api/companies`, `/api/companies/:id` | Company library |
| `GET /api/concepts`, `/api/concepts/:id` | Concept library |
| `GET /api/questions`, `/api/paths`, `/api/lessons` | Curriculum |
| `GET /api/search?q=…` | Search across all content types |
| `GET /api/content/meta` | Live D1 content counts |
| `POST /api/admin/seed` | Upsert Git content into D1 |
| `POST /api/admin/ingest` | Run ingestion |
| `POST /api/admin/content/sync` | Pull a batch of external curriculum files |
| `POST /api/admin/content/company-of-day` | Generate today's company |
| `POST /api/admin/editions/:date/compose` / `:date/publish` | Edition control |
| `POST /api/admin/editorial/enrich` | AI editorial enrichment |
| `POST /api/admin/editorial/:id/approve` / `/reject` | Human review |
| `POST /api/admin/curriculum/refresh` | Lesson/news links + staleness flags |
| `GET /api/admin/content/sync-runs` | Continuous content changelog |

## Environment variables

Worker (`apps/worker/wrangler.toml` / `.dev.vars`):

| Variable | Notes |
|---|---|
| `ENVIRONMENT` | `production` enables review gating and admin auth |
| `SITE_URL` | Canonical URL |
| `ADMIN_TOKEN` | Required for `/api/admin/*` in production |
| `AUTO_PUBLISH` | `true` skips human review (not recommended in production) |
| `EDITORIAL_PROVIDER` | `workers-ai` (default), `anthropic`, `openai`, `heuristic` |
| `EDITORIAL_MODEL` / `ANTHROPIC_MODEL` / `OPENAI_MODEL` | Model overrides |
| `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` | Provider keys |

The web app calls `https://engineer-daily-api.openappworld.com` in production
and `http://127.0.0.1:8788` in development. Set `PUBLIC_API_URL` at build time
if the API moves to another hostname.

**AI usage:** generation is capped at one concept, one question, one lesson, and
one company per day (four short calls). The Workers AI binding is enabled in
`wrangler.toml` and defaults to `@cf/meta/llama-3.3-70b-instruct-fp8-fast`, so
no external key is required. Cloudflare's free Workers AI allocation is 10,000
Neurons/day; this workload is a small fraction of it. Anthropic and OpenAI are
credit-based rather than permanently free, but four short calls a day cost
pennies. When no provider is available, a deterministic fallback fills the
slots.

## Adding content

- **Company (curated):** add to `content/companies.json`, run `npm run content:build`, re-seed D1.
- **Company (automatic):** add a candidate to `content/company-candidates.yaml`; the daily job picks it up.
- **Concept / question / lesson / path:** edit `content/concepts.json`, `content/questions.json`, `content/lessons/*.md`, or `content/paths/*.yaml`; build and re-seed.
- **New feed source:** add a record to `content/sources/ai.yaml` or `engineering.yaml`; `npm run content:validate` then build and re-seed.
- **New external curriculum source:** add an entry to `content/curriculum-sources.yaml` with `repo`, `branch`, `license`, and path globs under `groups`.

Re-seeding is safe: all entity inserts are upserts and removed Git items are deactivated.

## What's automated vs manual

| Task | Automated | How |
|---|---|---|
| Fetch news | Yes | Three ingestion crons |
| Add concepts/questions/lessons/companies from external repos | Yes | Checked every ingestion run; AI writes at most one of each per day |
| Add a company with a revenue-model section | Yes | Daily 06:00 UTC |
| Compose daily edition | Yes | 05:30 UTC (draft in production) |
| Publish edition | Manual in production | Admin approve + publish, or `AUTO_PUBLISH=true` |
| Link news to lessons / flag stale | Yes | Daily 06:00 UTC |
| Edit curated Git content | Manual | Edit `content/`, build, re-seed |
