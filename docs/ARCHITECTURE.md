# Engineer Daily — Proposed Architecture

> **Implementation status:** Proposed design, not a description of the running
> system. The migration plan in the final section has already landed, with
> differences: lessons are `.md` rather than `.mdx`, companies/concepts/questions
> remain JSON, and the store is D1 rather than KV. See
> [`../README.md`](../README.md) for the current architecture.

**Status:** Draft v0.1  
**Last updated:** 2026-11-21  
**Companion docs:** [SCOPE.md](./SCOPE.md) · [ML.md](./ML.md)

---

## 1. Architecture goals

1. **Content-first.** Pages must be fast, indexable, and readable without JavaScript.
2. **Durable.** No content disappears after 48 hours; everything is archived and queryable.
3. **Reliable.** Feed and AI failures degrade gracefully; the last good edition is always available.
4. **ML-ready.** Content is stored with stable IDs, metadata, and embeddings so search/recommendations can be added without re-architecting.
5. **Cheap to run.** Stay within Cloudflare's free/paid tiers at small scale.
6. **Maintainable by one person.** Boring, typed, tested, observable.

---

## 2. Constraints

- Cloudflare as the platform (Workers, D1, R2, KV, Queues, Vectorize, AI Gateway).
- TypeScript end-to-end.
- Solo developer / small team.
- English-first.
- Budget: free tier or < $50/month initially.
- Content must be reviewable via Git.

---

## 3. Recommended stack

| Layer | Recommendation | Alternatives considered | Why |
|---|---|---|---|
| Public site | **Astro 5 + React islands** | React Router v7, Next.js, SvelteKit | Astro gives SSG/SSR, MDX content collections, and excellent SEO with minimal JS; React islands reuse the interactive UI |
| API | **Hono on Cloudflare Workers** | Itty Router, raw Workers | Typed, lightweight, great middleware ecosystem |
| Database | **Cloudflare D1** | Postgres/Hyperdrive, Turso, Supabase | Relational queries, cheap, close to Workers; good for read-heavy content |
| Cache | **Cloudflare KV** | D1, R2 | Hot keys only (`daily:*`, `feed:*`); not a source of truth |
| Object storage | **Cloudflare R2** | S3 | Article snapshots, OG images, D1 exports, backups |
| Jobs | **Cloudflare Queues** | Cron-only, Durable Objects | Per-source retries, isolation, backpressure |
| Search | **D1 FTS5 + Vectorize hybrid** | Algolia, Meilisearch, Typesense | No extra service; semantic + keyword at this scale |
| ML | **Workers AI + AI Gateway + Anthropic/OpenAI** | Single provider | Cheap high-volume embeddings/classification; high-quality generation where it matters |
| Auth | **Better Auth on D1** | Clerk, Auth0, Supabase Auth | Portable, cheap, D1-native; Clerk is faster if you want to buy |
| Email | **Resend** | Postmark, Loops | Simple API, good deliverability |
| Analytics | **PostHog or Umami + Workers Analytics Engine** | Google Analytics | Privacy-friendly product analytics; edge metrics for ops |
| Errors | **Sentry** | Bugsnag | Best-in-class Worker support |
| CI/CD | **GitHub Actions** | GitLab CI | Standard, free for public repos |
| Testing | **Vitest + Miniflare + Playwright** | Jest, Cypress | Fast unit tests, realistic Worker integration, reliable e2e |
| Admin | **Astro routes behind Cloudflare Access** | Separate app | One codebase; Access handles SSO/MFA |

**Framework decision (D2):** Astro is recommended because the product is content-heavy and SEO matters. If the team strongly prefers a single React app, React Router v7 framework mode is the fallback. Do not start with Next.js unless you specifically need its ecosystem; it adds deployment complexity on Cloudflare.

---

## 4. System diagram

```
                         ┌──────────────────────────┐
                         │  Git content (MDX/YAML)  │
                         └────────────┬─────────────┘
                                      │ CI: validate + build
                                      ▼
                    ┌─────────────────────────────────┐
                    │ content-index + D1 seed SQL     │
                    └────────────┬────────────────────┘
                                 │
   ┌──────────────────┐          ▼
   │ Cron 0 * * * *   │──► Queues ──► Ingest Worker ──► D1 (articles)
   └──────────────────┘          │                      │
                                 ▼                      ▼
                          Feed health            Curation Worker
                                 │                      │
                                 ▼                      ▼
                          Admin alerts           D1 (editions)
                                                        │
   ┌──────────────────┐        ┌────────────────────────▼─────┐
   │ Astro web        │◄──────►│ Hono API Worker              │
   │ SSR + React      │        │ D1 · KV · R2 · Vectorize     │
   └──────────────────┘        └──────────────┬───────────────┘
                                              │
                                              ▼
                                     AI Gateway / Workers AI
                                     Anthropic / OpenAI
```

### Request flow

1. **Reader** hits an Astro page. Static pages are served from the edge; dynamic pages SSR from D1/KV.
2. **Interactive island** calls the API Worker for progress, search, or AI features.
3. **Cron** enqueues ingestion jobs; the queue consumer writes articles and health data.
4. **Daily cron** curates an edition, optionally drafts a briefing via AI, and publishes it.
5. **AI jobs** run asynchronously and write enrichment + provenance to D1.

---

## 5. Monorepo layout

```
engineer-daily/
├── apps/
│   ├── web/                 # Astro public site + admin pages
│   │   ├── src/pages/
│   │   ├── src/components/  # Astro + React islands
│   │   ├── src/layouts/
│   │   └── astro.config.mjs
│   └── worker/              # Hono API + cron + queue consumer
│       ├── src/routes/
│       ├── src/jobs/
│       ├── src/middleware/
│       └── wrangler.toml
├── packages/
│   ├── content/             # Zod schemas, loaders, build/validate scripts
│   ├── db/                  # D1 migrations, typed queries, seed helpers
│   ├── ml/                  # Providers, prompts, evals, embeddings
│   └── shared/              # Types, constants, utilities
├── content/
│   ├── companies/*.mdx
│   ├── curriculum/**/*.mdx
│   ├── questions/*.mdx
│   ├── paths/*.yaml
│   └── sources.yaml
├── scripts/                 # One-off tools (content import, seed, backfill)
├── docs/
└── .github/workflows/
```

### Package responsibilities

| Package | Responsibility |
|---|---|
| `packages/content` | Zod schemas for every content type; parse/validate MDX frontmatter; build `content-index.json`; generate D1 seed SQL |
| `packages/db` | Migrations, typed query functions, transaction helpers, seed/backfill scripts |
| `packages/ml` | Provider abstraction, prompt templates, output schemas, eval harness, embedding helpers |
| `packages/shared` | Shared types, date/timezone utils, error types, constants |

---

## 6. Content pipeline

Content lives in Git, not in TypeScript imports.

```
content/**/*.mdx
   │
   ├── CI: content:validate
   │     ├── Zod schema
   │     ├── duplicate IDs/slugs
   │     ├── broken internal links
   │     ├── prerequisite cycles
   │     ├── missing sources
   │     └── stale lastReviewedAt
   │
   ├── content:build
   │     ├── content-index.json   (for Astro static generation)
   │     ├── search-documents.json (for FTS/embedding backfill)
   │     └── seed.sql              (idempotent upserts into D1)
   │
   └── deploy
         ├── wrangler d1 migrations apply
         ├── seed D1
         └── deploy web + worker
```

### Why Git-backed content

- Review via pull request.
- Full history and blame.
- No CMS cost or vendor lock-in.
- Easy AI-assisted drafting: generate a branch, open a PR, review, merge.
- CI can enforce quality gates.

A CMS can be added later if non-technical editors need one. It should write to the same schema and still go through review.

### Content types

| Type | Format | Key fields |
|---|---|---|
| Company | MDX + frontmatter | `id`, `name`, `hq`, `regions`, `sector`, `impactThesis`, `hardProblems`, `techStack`, `sources`, `lastVerifiedAt` |
| Lesson | MDX + frontmatter | `id`, `title`, `level`, `prerequisites`, `objectives`, `estimatedMinutes`, `sources`, `reviewedBy`, `lastReviewedAt` |
| Case study | MDX + frontmatter | Same as lesson + `requirements`, `estimation`, `api`, `dataModel`, `deepDives`, `failureModes`, `rubric` |
| Question | MDX + frontmatter | `id`, `question`, `type`, `difficulty`, `hint`, `rubric`, `companyTags`, `conceptTags` |
| Path | YAML | `id`, `title`, `audience`, `modules[]` |
| Source | YAML | `id`, `name`, `url`, `category`, `reputation`, `active` |

---

## 7. Data model

D1 is the source of truth for runtime data. Content tables are seeded from Git; ingestion tables are written by workers.

### Content tables

| Table | Purpose | Key columns |
|---|---|---|
| `companies` | Company directory | `id`, `slug`, `name`, `hq_country`, `hq_city`, `regions_json`, `sector_json`, `impact_thesis`, `tech_stack_json`, `sources_json`, `last_verified_at`, `status` |
| `concepts` | Concept library | `id`, `slug`, `name`, `category`, `level`, `simple_explanation`, `advanced_explanation` |
| `concept_edges` | Prerequisite/related graph | `from_id`, `to_id`, `type` (`prerequisite`, `related`) |
| `lessons` | Curriculum lessons | `id`, `slug`, `title`, `level`, `estimated_minutes`, `body_md`, `objectives_json`, `sources_json`, `reviewed_by`, `last_reviewed_at`, `status` |
| `lesson_concepts` | Lesson ↔ concept links | `lesson_id`, `concept_id` |
| `paths` | Learning paths | `id`, `slug`, `title`, `audience`, `description` |
| `path_items` | Ordered path modules | `path_id`, `lesson_id`, `position`, `optional` |
| `questions` | Interview bank | `id`, `slug`, `question`, `type`, `difficulty`, `hint`, `rubric_md`, `company_tags_json`, `concept_tags_json` |
| `sources` | Feed sources | `id`, `name`, `url`, `category`, `reputation`, `active`, `etag`, `last_modified`, `last_fetched_at`, `last_error`, `error_count` |

### Runtime tables

| Table | Purpose | Key columns |
|---|---|---|
| `articles` | Ingested articles | `id`, `canonical_url`, `title`, `author`, `source_id`, `published_at`, `fetched_at`, `summary`, `key_takeaways_json`, `why_it_matters`, `language`, `word_count`, `read_time`, `quality_score`, `content_hash`, `embedding_id`, `status` |
| `tags` | Normalised tags | `id`, `slug`, `name`, `kind` |
| `article_tags` | Article ↔ tag | `article_id`, `tag_id`, `confidence` |
| `editions` | Daily editions | `id`, `date`, `status`, `briefing_md`, `created_at`, `published_at` |
| `edition_items` | Edition contents | `edition_id`, `article_id`, `section`, `position`, `editor_note` |
| `edition_extras` | Company/concept/question of the day | `edition_id`, `kind`, `entity_id` |
| `ai_jobs` | AI job ledger | `id`, `type`, `input_ref`, `status`, `model`, `prompt_version`, `output_json`, `confidence`, `cost_usd`, `review_status`, `created_at` |
| `search_documents` | Search index source | `id`, `type`, `entity_id`, `title`, `body`, `metadata_json` |

AI news extends `articles` with taxonomy, entity, cluster, impact, and lifecycle columns, and adds `edition_sections`, `news_clusters`, `news_entities`, `lesson_news_links`, `curriculum_updates`, and `content_freshness_flags`. See [AI_NEWS_AND_CURRICULUM.md](./AI_NEWS_AND_CURRICULUM.md).

### User tables

| Table | Purpose | Key columns |
|---|---|---|
| `users` | Accounts | `id`, `email`, `name`, `provider`, `created_at` |
| `user_preferences` | Personalisation | `user_id`, `interests_json`, `level`, `daily_goal_minutes`, `timezone`, `onboarding_completed` |
| `user_progress` | Progress | `user_id`, `item_type`, `item_id`, `status`, `progress`, `last_seen_at` |
| `bookmarks` | Saved items | `user_id`, `item_type`, `item_id`, `created_at` |
| `notes` | Notes/highlights | `user_id`, `item_type`, `item_id`, `body`, `updated_at` |
| `quiz_attempts` | Practice results | `id`, `user_id`, `question_id`, `answer`, `score`, `feedback`, `created_at` |
| `review_queue` | Spaced repetition | `user_id`, `concept_id`, `due_at`, `interval_days`, `ease`, `repetitions` |
| `events` | Product analytics | `id`, `user_id`, `session_id`, `type`, `payload_json`, `created_at` |
| `device_links` | Anonymous → account merge | `device_id`, `user_id`, `created_at` |

### Conventions

- All IDs are stable, URL-safe strings (ULID or slug + hash).
- All timestamps are UTC ISO-8601.
- JSON columns are validated by Zod on write.
- Soft-delete with `status` for editorial content.
- `created_at` / `updated_at` on every mutable table.

---

## 8. API design

Base: `/api/v1`. JSON only. Zod-validated inputs. Cursor pagination. ETag + `Cache-Control`.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/editions/latest` | Latest published edition (AI lead section first) |
| `GET` | `/editions/:date` | Edition by date |
| `GET` | `/editions/:date/sections/:section` | Section slice (e.g. `ai`) |
| `GET` | `/editions` | Paginated archive |
| `GET` | `/news` | AI news archive/filter by domain, type, company, modality, impact |
| `GET` | `/news/latest` | Latest AI items for the edition's live strip |
| `GET` | `/news/clusters/:id` | Story cluster + coverage |
| `GET` | `/articles` | Filter by tag/source/category/date |
| `GET` | `/articles/:id` | Article detail |
| `GET` | `/companies` | Filter by region/sector/impact |
| `GET` | `/companies/:slug` | Company profile |
| `GET` | `/concepts` | Concept list |
| `GET` | `/concepts/:slug` | Concept detail + graph |
| `GET` | `/lessons/:slug` | Lesson detail |
| `GET` | `/paths` | Learning paths |
| `GET` | `/paths/:slug` | Path + ordered modules |
| `GET` | `/questions` | Filter by type/difficulty/tag |
| `GET` | `/search` | Hybrid search |
| `GET` | `/me/progress` | Current user/device progress |
| `POST` | `/me/progress` | Upsert progress |
| `POST` | `/me/bookmarks` | Toggle bookmark |
| `POST` | `/me/notes` | Upsert note |
| `POST` | `/quiz/attempts` | Submit quiz answer |
| `GET` | `/review/queue` | Due reviews |
| `POST` | `/ai/mock-interview` | Start/continue mock interview (streaming) |
| `GET` | `/admin/feed-health` | Source health (admin only) |
| `POST` | `/admin/editions/:date/publish` | Publish edition (admin only) |

### API conventions

- Error envelope: `{ error: { code, message, requestId } }`.
- Request ID in every response and log line.
- `429` with `Retry-After` for rate limits.
- `503` with `Retry-After` when daily edition is unavailable.
- Streaming (`text/event-stream`) for AI responses.
- OpenAPI spec generated from Zod schemas.

---

## 9. Frontend architecture

### Rendering strategy

| Route | Strategy | Why |
|---|---|---|
| `/` | SSR + client island | AI-led daily edition, personalised but fast |
| `/archive`, `/archive/[date]` | SSG/ISR | Static, SEO-friendly |
| `/stories/[clusterId]` | SSG/ISR | Story cluster with primary source + coverage |
| `/articles/[id]` | SSG/ISR | Static metadata + summary |
| `/companies`, `/companies/[slug]` | SSG/ISR | SEO, filters via client island |
| `/learn`, `/learn/[path]` | SSG | Content-heavy, cacheable |
| `/learn/[path]/[lesson]` | SSG + client island | Static lesson, interactive progress/quiz |
| `/concepts`, `/concepts/[slug]` | SSG/ISR | SEO |
| `/interview` | SSR + client island | Interactive practice |
| `/search` | SSR + client island | Query-dependent |
| `/bookmarks`, `/settings` | SSR + client island | User-specific |
| `/admin/*` | SSR behind Access | Internal |

### State management

- **Server state:** TanStack Query in React islands.
- **Local/global UI state:** Zustand or React Context. Do **not** use one `useState` per component for shared progress (the current bug).
- **Persistence:** localStorage for anonymous users; D1 for signed-in users; merge on login.
- **Optimistic updates:** bookmarks, progress, notes.

### Component strategy

- Astro components for static layout, typography, cards, SEO.
- React islands for:
  - Today dashboard
  - Reader panel
  - Search command palette
  - Progress/streak widgets
  - Quiz and review queue
  - Mock interview chat
  - Admin tables

### Accessibility

- Semantic landmarks and headings.
- Focus trap and restore for panels/modals.
- Keyboard shortcuts with visible help.
- `prefers-reduced-motion` support.
- Colour contrast ≥ 4.5:1.
- Alt text for diagrams and thumbnails.

---

## 10. Ingestion and curation

### Continuous AI news + hourly feeds

```
Cron "*/15 * * * *"  (tier-1 AI sources; respect per-source interval)
Cron "0 * * * *"    (tier-2 press + general feeds)
Cron "0 */6 * * *"  (research sources: arXiv, OpenReview, HF)
  → enqueue one message per due source
  → consumer fetches with ETag/If-Modified-Since
  → parse by adapter (RSS/Atom/JSON/sitemap/HTML/GitHub/HF/arXiv/HN)
  → normalise + canonicalise URL
  → exact dedupe
  → upsert article
  → update source health
  → enqueue enrichment (classify, entities, embed, cluster, score)
```

See [AI_NEWS_AND_CURRICULUM.md](./AI_NEWS_AND_CURRICULUM.md) for the full AI news pipeline.

### Daily edition curation

```
Cron "30 5 * * *"
  → load candidate AI news (last 72h) + engineering articles
  → filter quality/age/URL
  → score (recency, quality, source reputation, novelty, diversity, impact)
  → semantic dedupe + story clustering + MMR diversity
  → select 5–8 AI items for the lead section
  → select 3–5 engineering/systems items
  → pick company/concept/question
  → draft briefing (AI, optional)
  → create edition in "draft" with AI section first
  → editorial review or auto-publish if confidence high
  → publish + invalidate KV cache
```

### Failure handling

- Per-source isolation: one bad feed never blocks the rest.
- Retries with exponential backoff and jitter.
- Dead-letter queue for repeated failures.
- Auto-disable source after N consecutive failures; alert admin.
- If curation produces < 5 AI items or < 5 total items, fall back to the last published edition.
- If AI news is slow, expand the engineering/systems sections instead of padding with minor releases.
- If AI fails, publish without AI-generated fields; mark them as missing.

### Health tracking

| Metric | Use |
|---|---|
| `last_fetched_at` | Staleness |
| `last_error` | Debugging |
| `error_count` | Auto-disable |
| `articles_last_run` | Detect empty/blocked feeds |
| `p95_fetch_ms` | Slow sources |
| `duplicate_rate` | Feed quality |

---

## 11. Search

### Hybrid search pipeline

```
query
  → normalise + spellcheck
  → keyword search (D1 FTS5, top 50)
  → embed query → Vectorize top 50
  → merge with reciprocal rank fusion
  → filter by type/category/level/region
  → optional rerank (Cohere/Workers AI)
  → return top 20 with highlights
```

### Indexing

- `search_documents` holds title, body text, metadata.
- FTS5 virtual table for keyword search (verify D1 support in a spike; fallback to D1 `LIKE` + Vectorize).
- Vectorize index for semantic search.
- Re-index on content publish and article enrichment.
- Store embedding model + version with each vector.

### UX

- `⌘K` command palette.
- Grouped results by type.
- Recent searches.
- "No results" suggestions.
- Search analytics: query, zero-result rate, click-through.

---

## 12. Auth and progress

### Anonymous-first

- Generate a `device_id` on first visit (cookie + localStorage).
- Store progress locally and sync to D1 under `device_id`.
- No login wall.

### Optional accounts

- Magic link (email) and/or OAuth (GitHub, Google).
- Session cookie, HTTP-only, secure, SameSite=Lax.
- On sign-in, merge `device_id` data into the user account.
- Provide export/delete.

### Admin

- Cloudflare Access in front of `/admin/*`.
- Role check in the Worker (`admin`, `editor`).
- Audit log for every mutation.

---

## 13. ML integration

See [ML.md](./ML.md) for the full plan. Summary:

- **Embeddings** for semantic dedupe, related content, and search.
- **Classification** for tags, language, and quality.
- **Generation** for summaries, briefings, company drafts, quizzes, and mock interviews.
- **Human review** for anything published as editorial content.
- **Provenance** stored for every AI output.
- **Fallbacks** so the site works without AI.

---

## 14. Deployment

### Environments

| Environment | Purpose | Data |
|---|---|---|
| Local | Development | Miniflare + local D1/KV/R2 |
| Preview | Per-PR deploy | Staging D1 (shared) or ephemeral D1 |
| Staging | Pre-production validation | Staging D1/R2/KV |
| Production | Live | Production D1/R2/KV |

### CI/CD pipeline

```
PR opened
  → install
  → lint + format check
  → typecheck
  → unit tests
  → content:validate
  → build
  → integration tests (Miniflare)
  → e2e smoke (Playwright)
  → deploy preview
  → comment preview URL

Merge to main
  → repeat checks
  → apply D1 migrations
  → seed content
  → deploy worker
  → deploy web
  → smoke test production
  → tag release
```

### Migrations

- SQL files in `packages/db/migrations`.
- `wrangler d1 migrations apply <DB> --env <env>`.
- Forward-only; no destructive changes without a backup.
- Seed content is idempotent (`INSERT ... ON CONFLICT DO UPDATE`).

### Rollback

- Workers support versioned deployments and instant rollback.
- D1: restore from the latest R2 backup if a migration is bad.
- Web: redeploy the previous build.

---

## 15. Security

| Area | Control |
|---|---|
| Transport | HTTPS only, HSTS |
| Headers | CSP, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` |
| CORS | Allowlist the production web origin; no `*` for write endpoints |
| Input | Zod validation on every query/body |
| Rate limits | Per IP + session; stricter for AI endpoints |
| Auth | HTTP-only session cookies; CSRF protection; secure passwordless flow |
| Admin | Cloudflare Access + role check |
| SSRF | Feed URLs allowlisted; block private IPs and non-HTTP schemes |
| HTML | Sanitise any rendered third-party HTML (DOMPurify) |
| Secrets | Wrangler secrets; never in Git |
| Dependencies | `npm audit` + Dependabot/Renovate |
| Logging | No PII, no tokens, no full request bodies |
| AI | Prompt-injection defences; treat retrieved content as untrusted |

---

## 16. Observability

| Signal | Tool |
|---|---|
| Errors | Sentry (Worker + browser) |
| Logs | Structured JSON with request ID, route, latency, status |
| Metrics | Workers Analytics Engine + Cloudflare dashboard |
| Cron health | Heartbeat to Healthchecks.io / Better Stack |
| Feed health | Admin dashboard + daily digest |
| AI usage | AI Gateway logs + `ai_jobs` table |
| Product analytics | PostHog/Umami events |
| Uptime | Cloudflare Health Checks or external monitor |
| Alerts | Discord/Slack/email for cron failure, feed outage, error spike, cost anomaly |

### Key alerts

- Daily curation did not run or produced < 5 articles.
- A source has failed 3 consecutive times.
- API error rate > 1% for 5 minutes.
- P95 latency > 1s for 10 minutes.
- AI spend > 80% of monthly budget.
- D1 storage > 80% of limit.

---

## 17. Testing strategy

| Layer | Tool | What |
|---|---|---|
| Unit | Vitest | Scoring, dedupe, parsing, date/timezone, Zod schemas, prompt output validation |
| Integration | Vitest + Miniflare | API routes with real D1/KV bindings; cron/queue handlers |
| Content | Custom validator | Schema, links, prerequisites, sources, freshness |
| E2E | Playwright | Read edition, search, bookmark, complete lesson, sign in, mock interview |
| Accessibility | axe-core | Public pages and interactive islands |
| Visual | Playwright screenshots | Key pages and responsive breakpoints |
| Load | k6 / Artillery | API and search under expected traffic |
| ML evals | Promptfoo / custom | Summary quality, tag F1, citation validity, RAG faithfulness |

**Coverage target:** 80%+ on core business logic (`packages/content`, `packages/db`, curation, ML output validation). Do not chase coverage on UI glue.

---

## 18. Performance and scaling

### Targets

- LCP < 2.5s, INP < 200ms, CLS < 0.1.
- API P95 < 300ms cached, < 800ms uncached.
- Search P95 < 500ms.
- Daily edition page cached at the edge for 5 minutes.

### Tactics

- Static generation for content pages.
- Edge caching with stale-while-revalidate.
- Pagination everywhere; no unbounded queries.
- Image resizing via Cloudflare Images or R2 + Worker.
- Bundle budgets: < 150KB JS on content pages.
- Lazy-load interactive islands.
- Prefetch likely next pages.
- Batch D1 reads; avoid N+1.
- Cache embeddings and search results.

### Scaling path

1. 0–10k MAU: single D1, KV cache, Workers free/paid.
2. 10–100k MAU: D1 read replicas, more aggressive edge caching, queue concurrency tuning.
3. 100k+ MAU: consider Hyperdrive + Postgres or a dedicated search service if D1/Vectorize limits are hit.

---

## 19. Cost model (rough)

| Item | Small scale (10k MAU) | Notes |
|---|---|---|
| Workers Paid | $5/mo | Required for Queues/limits |
| D1 | ~$0–10/mo | Read-heavy; watch rows read |
| KV | ~$0–5/mo | Small hot cache |
| R2 | ~$1–5/mo | Backups, images |
| Vectorize | ~$0–10/mo | Depends on dimensions/vectors |
| Workers AI | ~$5–20/mo | Embeddings + cheap classification |
| External LLM | ~$10–50/mo | Summaries/briefings/mock interviews; cache aggressively |
| Sentry/PostHog | Free tier | Upgrade later |
| **Total** | **~$25–100/mo** | Set budget alerts |

Cost controls: cache AI outputs, batch embeddings, use small models for high-volume tasks, cap mock-interview turns, and enforce per-user quotas.

---

## 20. Migration plan (from current repo)

1. **Freeze feature work** on the current app; keep it running.
2. **Write schemas** for companies, lessons, questions, paths, sources.
3. **Build the content pipeline** (`content:validate`, `content:build`, `seed.sql`).
4. **Create D1** with migrations and seed the existing 20 companies / 15 concepts / 12 questions.
5. **Build the API** for editions, articles, companies, concepts, search, progress.
6. **Build the new Astro site** alongside the current one; compare output.
7. **Migrate content** from `data/*.json` to `content/**/*.mdx`; enrich with sources.
8. **Cut over** DNS/traffic; keep the old app for one week as a fallback.
9. **Decommission** old KV keys and bundled JSON imports.
10. **Post-launch:** add accounts, personalisation, and ML features behind flags.

---

## 21. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Content quality is poor or generic | Product has no moat | Source-first writing, expert review, citations, editorial standards |
| AI hallucinations | Reputation damage | Human review, citation validation, "draft" labels, evals |
| Scope creep | Never ships | Milestones with exit criteria; cut features, not quality |
| Feed fragility / legal issues | Broken ingestion or takedowns | Per-source isolation, health alerts, summaries only, attribution |
| Cloudflare vendor lock-in | Migration pain | Abstract providers behind packages; keep content in Git |
| Cost overrun | Unsustainable | Budget alerts, caching, quotas, small models |
| Solo burnout | Stalls | Boring architecture, automation, phased roadmap |
| SEO competition | Low discovery | Original curriculum, long-tail lesson pages, structured data |
| Privacy/regulatory | Legal risk | Consent, data export/delete, no PII in logs, DPA with providers |

---

## 22. Decisions

1. **Frontend:** **Decided** — Astro + React islands.
2. **Auth:** **Decided** — Better Auth on D1.
3. **Search:** D1 FTS5 + Vectorize (recommended) vs a managed search service — still open.
4. **Content authoring:** **Decided** — Git-backed MDX/JSON.
5. **ML providers:** **Decided** — Workers AI + Anthropic/OpenAI hybrid.
6. **AI news placement:** **Decided** — merged into the main daily edition as the lead section; no separate `/ai` hub.
7. **Accounts:** **Decided** — anonymous-first, optional sync.
8. **v1 launch focus:** **Decided** — AI news + daily edition first.
