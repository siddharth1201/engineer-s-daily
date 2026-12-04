# Engineer Daily — Planning Docs

> **Implementation status:** These are design documents. For how the system
> actually works today, see [`../README.md`](../README.md) and
> [`../DEPLOY.md`](../DEPLOY.md). Some sections below describe proposed
> components that are not implemented (for example Queues, Vectorize, R2,
> Better Auth, and a `packages/ml` package).

| Document | What it answers |
|---|---|
| [SCOPE.md](./SCOPE.md) | Who the product is for, what v1 includes, functional/non-functional requirements, content standards, success metrics, milestones |
| [ARCHITECTURE.md](./ARCHITECTURE.md) | Proposed stack, system diagram, data model, API, content pipeline, deployment, security, observability, migration plan |
| [ML.md](./ML.md) | Where ML fits, use cases, providers, pipelines, guardrails, evaluation, cost, phased rollout |
| [AI_NEWS_AND_CURRICULUM.md](./AI_NEWS_AND_CURRICULUM.md) | AI news ingestion, multi-axis categorization, story clustering, the AI lead section in the daily edition, and the "stable spine + living layer" curriculum model |

## Summary of the proposed direction

- **Product:** a daily learning OS for engineers, led by an AI news section, with a real system design curriculum, a global company directory, and interview practice.
- **Content:** Git-backed MDX/JSON with Zod validation, seeded into D1; no more hardcoded imports.
- **Frontend:** Astro + React islands for SEO and fast content pages.
- **Backend:** Hono on Cloudflare Workers; D1 for data, KV for cache, R2 for assets/backups, Queues for ingestion.
- **Search:** hybrid D1 FTS5 + Vectorize.
- **ML:** embeddings and semantic search first; reviewed summaries/edition briefings second; RAG and mock interviews later.
- **Non-negotiables:** human review for editorial AI, citations, provenance, graceful fallbacks, and a durable archive.

## Decisions

**Decided (2026-12-02)**

- **AI news placement:** merged into the main daily edition as the lead section. No separate `/ai` hub. AI is a first-class section and archive filter.
- **Frontend:** Astro + React islands.
- **Accounts:** anonymous-first + optional sync.
- **Content authoring:** Git-backed MDX/JSON.
- **Auth:** Better Auth on D1.
- **ML providers:** Workers AI + Anthropic/OpenAI hybrid.
- **Launch scope:** AI news + daily edition first.

**Still open**

1. Search: D1 FTS5 + Vectorize (recommended) vs a managed search service.

## Suggested first build milestone

1. Content schemas + `content:validate` / `content:build`.
2. AI source registry (`content/sources/ai.yaml`) + scheduler + fetcher + exact dedupe.
3. D1 migrations + seed the existing companies/concepts/questions.
4. Archive API + Astro archive pages, with the AI lead section rendered first.
5. Hybrid search.
6. CI, tests, observability, and a production checklist.

That foundation makes everything else — curriculum, companies, accounts, ML — additive rather than a rewrite. The source registry and fetcher come early because the AI lead section is only as good as the signal underneath it.
