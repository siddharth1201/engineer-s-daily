# AI News + Living Curriculum — Feature Plan

> **Implementation status:** The AI-led edition, source registry, dedup, and
> Git-backed curriculum are implemented. The external curriculum sync now pulls
> from `donnemartin/system-design-primer` and the official
> `design-gurus/grokking-system-design` companion repo (both CC BY 4.0) and
> auto-adds AI-written concepts, questions, lessons, and company profiles (one
> of each per day, sources used as reference only). The proposed Queues,
> embeddings/Vectorize, and separate scheduler/fetcher/enricher workers in the
> later sections are not implemented; the current system is a single Worker on
> cron + D1. See [`../README.md`](../README.md).

**Status:** Draft v0.1  
**Last updated:** 2026-12-02  
**Companion docs:** [SCOPE.md](./SCOPE.md) · [ARCHITECTURE.md](./ARCHITECTURE.md) · [ML.md](./ML.md)

---

## 1. Verdict on the idea

**Strong:** AI news is high-demand, and categorizing it by *research / coding / content generation / products / infrastructure / policy* is genuinely useful. Linking each story to the curriculum is the differentiator — most AI newsletters tell you what happened; almost none tell you what to learn from it.

**Decision (2026-12-02): AI news is merged into the main daily edition as the lead section.** There is no separate `/ai` product surface. AI is a first-class section and archive filter, not a separate destination.

**Needs care:**

1. **Volume is not value.** If you ingest 100 sources and show everything, you've built another noisy feed. The product must dedupe, cluster, rank, and summarize.
2. **Curriculum should not churn daily.** Stable lesson IDs and URLs matter for trust, SEO, and learning. Daily updates should be *additive*: new examples, "in the news" links, a daily drill, a "what changed" note. Core lesson rewrites happen weekly/monthly with review.
3. **Many AI companies don't have clean RSS.** You need source adapters (RSS, sitemap, HTML changelog, GitHub releases, Hugging Face API, arXiv, HN API), not just a feed list.
4. **LLM classification at volume gets expensive and noisy.** Use a tiered approach: rules first, small model for most items, larger model only for ambiguous/high-impact items.
5. **Dedupe is the product.** Twenty outlets covering the same launch should become one story with a primary source and "also covered by" links.

So: **yes to the feature, with a "signal over volume" and "stable curriculum + living layer" design, surfaced as the lead section of the daily edition.**

---

## 2. Goals and non-goals

### Goals

- Ingest from 100+ AI sources: labs, research, coding tools, content tools, infrastructure, policy, open source.
- Categorize every item across multiple dimensions (domain, content type, modality, impact, lifecycle, audience).
- Extract entities: company, lab, product, model, version, benchmark, person, dataset, hardware.
- Cluster duplicate coverage into a single story.
- Rank by impact, novelty, source authority, and user relevance.
- Produce a daily AI lead section within the main edition, with sub-sections and "what to learn" links.
- Link every story to 1–3 concepts/lessons.
- Keep the curriculum fresh without rewriting it daily.
- Let users follow companies, topics, and modalities.

### Non-goals

- A real-time firehose or social feed.
- Full-text mirroring of third-party articles.
- Fully autonomous publishing of editorial content.
- AI news replacing the rest of the product. It leads the edition, but system design, companies, and interview practice remain core.
- Chasing every minor release. The default is signal, not completeness.

---

## 3. Taxonomy

Use a **multi-axis taxonomy**, not a single category. One item can be `Research` + `Model release` + `Multimodal` + `Major` + `Developer`.

### Axis 1 — Domain (vertical)

| Domain | Examples |
|---|---|
| Research & Science | Papers, benchmarks, datasets, methods |
| Models & Training | New models, fine-tuning, RLHF, evals, reasoning |
| Coding & Developer Tools | Copilots, agents, IDEs, code review, CI |
| Content Creation | Text, image, video, audio, design, marketing |
| Agents & Automation | Tool use, workflows, MCP, orchestration, computer use |
| Infrastructure & Hardware | GPUs, TPUs, inference, serving, data centers, chips |
| Enterprise & Productivity | Enterprise AI, search, docs, meetings, CRM |
| Consumer Products | Chatbots, assistants, apps, subscriptions |
| Safety, Alignment & Policy | Regulation, safety incidents, alignment research |
| Open Source & Community | OSS models, frameworks, datasets, community projects |

### Axis 2 — Content type

`research-paper`, `model-release`, `product-launch`, `feature-update`, `api-sdk-change`, `pricing-change`, `benchmark-eval`, `open-source-release`, `partnership-acquisition`, `funding`, `policy-regulation`, `safety-incident`, `tutorial-guide`, `opinion-analysis`, `event`.

### Axis 3 — Modality

`text`, `code`, `image`, `video`, `audio`, `3d`, `robotics`, `multimodal`.

### Axis 4 — Impact

- **major** — new frontier model, major product launch, significant policy change, major safety incident.
- **notable** — meaningful feature/API update, strong research result, notable funding/partnership.
- **minor** — small docs update, minor patch, incremental improvement.

### Axis 5 — Lifecycle

`announced`, `preview`, `ga`, `deprecated`, `retired`.

### Axis 6 — Audience

`developer`, `researcher`, `enterprise`, `consumer`, `policymaker`.

### Controlled vocabulary

Store the taxonomy in `content/taxonomy.yaml` with a `version`. Every classification stores the taxonomy version. Changes require a migration/reclassification plan.

---

## 4. Source registry

Create `content/sources/ai.yaml`. A source is a configuration record, not code.

```yaml
- id: openai-news
  name: OpenAI
  url: https://openai.com/news/rss.xml
  type: rss                 # rss | atom | json | sitemap | html | github | huggingface | arxiv | hn
  tier: 1                   # 1 = official lab/company, 2 = major press, 3 = community
  official: true
  domains: [research, models, products, coding]
  fetch_interval_minutes: 30
  parser:
    selectors: {}           # for html adapters
  active: true
```

### Source tiers

| Tier | Meaning | Examples | Use |
|---|---|---|---|
| 1 | Official lab/company blog, changelog, docs, research page | OpenAI, Anthropic, DeepMind, Meta AI, NVIDIA, Hugging Face, Mistral, Cohere, xAI, DeepSeek, Qwen, GitHub, Cursor, Replit | Primary source of truth; preferred cluster representative |
| 2 | Major tech press and analysis | The Verge AI, TechCrunch AI, VentureBeat AI, Ars Technica, MIT Tech Review, Wired, Import AI, The Batch, Latent Space, Interconnects, Simon Willison | Context, analysis, secondary coverage |
| 3 | Community and discovery | Hacker News, r/MachineLearning, r/LocalLLaMA, Product Hunt, GitHub trending, HF trending | Signal detection, not authority |

### Source adapter types

| Adapter | Use | Notes |
|---|---|---|
| `rss` / `atom` | Blogs, news | `fast-xml-parser`; conditional GET |
| `json` | JSON Feed | Parse `items[]` |
| `sitemap` | Changelogs/news indexes | Parse sitemap XML, fetch new URLs |
| `html` | JS-light changelogs | `HTMLRewriter` with selectors |
| `github` | OSS releases | GitHub Releases API; use a token |
| `huggingface` | Models/datasets | HF API; model cards, trending |
| `arxiv` | Papers | arXiv API / OAI-PMH |
| `hn` | Community signal | Algolia HN API |

For JS-heavy pages (some changelogs), use **Cloudflare Browser Rendering** sparingly — it's more expensive and slower. Start with RSS/sitemap/API adapters and add rendering only for high-value sources.

### Seed source list (not exhaustive)

**Tier 1 — labs and model companies:** OpenAI, Anthropic, Google DeepMind, Google AI, Meta AI, Microsoft AI, NVIDIA, Hugging Face, Mistral, Cohere, xAI, Perplexity, Stability AI, Runway, ElevenLabs, Suno, Together AI, Groq, Cerebras, Databricks, AWS AI, Azure AI, IBM Research, Salesforce AI, Adobe, DeepSeek, Qwen/Alibaba, Baidu, ByteDance, Tencent, Zhipu, Moonshot, MiniMax, 01.AI, Naver, Kakao, Upstage, Sakana AI, AI21, Aleph Alpha, Character AI, Inflection, Adept.

**Tier 1 — coding and developer tools:** GitHub, Cursor, Windsurf/Codeium, Replit, Sourcegraph, JetBrains AI, Zed, Continue, Aider, Cline, Claude Code, OpenAI Codex, Devin, Factory, Augment, Qodo, CodeRabbit, Greptile, Vercel AI, LangChain, LlamaIndex, Weights & Biases, Modal, Replicate, Fal, Anyscale.

**Tier 1 — content creation:** OpenAI (Sora/DALL·E), Midjourney, Stability AI, Runway, Pika, Luma, Veo/Google, ElevenLabs, Suno, Udio, HeyGen, Synthesia, Descript, Adobe Firefly, Canva, Figma, Jasper, Copy.ai, Writer, Typeface.

**Tier 2 — press and analysis:** The Verge AI, TechCrunch AI, VentureBeat AI, Ars Technica, MIT Technology Review, Wired AI, Axios AI, Reuters/Bloomberg tech, SemiAnalysis, Import AI, The Batch, TLDR AI, Ben's Bites, Latent Space, Interconnects, Simon Willison, Hacker News AI.

**Research:** arXiv (cs.AI, cs.LG, cs.CL, cs.CV), Papers with Code, OpenReview, Semantic Scholar, NeurIPS/ICML/ICLR, Google Research, Microsoft Research, Meta AI, DeepMind, Anthropic Research, OpenAI Research.

---

## 5. Worker topology

Start with **three workers**, not eight. Split further only when a queue backs up or a concern needs isolation.

```
┌─────────────────────┐
│ scheduler (cron)    │  every 15 min
│ - due-source calc   │
│ - enqueue fetch     │
└─────────┬───────────┘
          ▼
┌─────────────────────┐
│ fetcher (queue)     │  per source
│ - fetch/parse       │
│ - normalize         │
│ - exact dedupe      │
│ - enqueue enrich    │
└─────────┬───────────┘
          ▼
┌─────────────────────┐
│ enricher (queue)    │  per article
│ - classify          │
│ - extract entities  │
│ - embed             │
│ - cluster           │
│ - score             │
└─────────┬───────────┘
          ▼
┌─────────────────────┐
│ D1 + Vectorize      │
└─────────┬───────────┘
          ▼
┌─────────────────────┐
│ api + web           │
│ - daily edition     │
│   (AI lead section) │
│ - archive/filters   │
│ - curriculum links  │
└─────────────────────┘

Daily 05:00 UTC → curator worker (select AI + engineering stories, draft edition)
Daily 05:30 UTC → publish daily edition (AI section first)
Daily 06:00 UTC → curriculum worker (link news → lessons, daily drill)
Weekly          → curriculum review worker (freshness, gaps)
```

### Worker responsibilities

| Worker | Trigger | Responsibility |
|---|---|---|
| `scheduler` | Cron `*/15 * * * *` | Determine which sources are due; enqueue fetch jobs; enforce rate limits |
| `fetcher` | Queue `news-fetch` | Fetch, parse, normalize, exact-dedupe, write `articles`, enqueue enrichment |
| `enricher` | Queue `news-enrich` | Classify, extract entities, embed, cluster, score, write `ai_jobs` |
| `curator` | Cron `30 5 * * *` | Select AI + engineering stories, compose the daily edition with the AI lead section, generate draft briefing, send to review queue |
| `curriculum` | Cron `0 6 * * *` | Link news to lessons/concepts, update "in the news", generate daily drill, flag stale content |
| `api` | HTTP | Serve editions, news archive, curriculum, search |
| `web` | HTTP | Astro pages and React islands |

### Queues

- `news-fetch` — one message per source.
- `news-enrich` — one message per new article.
- `news-cluster` — optional, if clustering needs its own throughput.
- `curriculum-review` — one message per lesson needing review.
- Dead-letter queues for each.

### Scheduling

| Schedule | Job |
|---|---|
| `*/15 * * * *` | Tier-1 source fetch (respect per-source interval) |
| `0 * * * *` | Tier-2 press refresh, feed cache refresh |
| `0 */6 * * *` | Research sources (arXiv, OpenReview, HF) |
| `0 5 * * *` | Select AI section candidates + draft edition briefing |
| `30 5 * * *` | Publish main daily edition with AI lead section |
| `0 6 * * *` | Curriculum living-layer update |
| `0 7 * * 0` | Weekly curriculum review + digest |
| `0 8 1 * *` | Monthly freshness audit + source review |

---

## 6. Ingestion pipeline

```
source due
  → conditional GET (ETag / If-Modified-Since)
  → fetch with timeout + User-Agent
  → parse by adapter
  → extract title, URL, author, published date, summary, content (if allowed)
  → canonicalise URL (strip UTM, resolve redirects)
  → exact dedupe by URL hash
  → store article with `status = fetched`
  → enqueue enrichment
```

### Robustness rules

- One bad source never blocks the rest.
- Per-domain concurrency and rate limits.
- Retries with exponential backoff + jitter.
- Respect `robots.txt` and terms of service.
- Auto-disable a source after N consecutive failures; alert admin.
- Track `last_fetched_at`, `last_error`, `error_count`, `articles_last_run`.
- Never store full article text unless licensed. Store metadata + summary.
- Use content hashes to avoid reprocessing unchanged items.

---

## 7. Classification and entity extraction

### Output schema

```ts
const NewsClassification = z.object({
  contentTypes: z.array(z.enum([...])).min(1),
  domains: z.array(z.enum([...])).min(1),
  modalities: z.array(z.enum([...])).default([]),
  impact: z.enum(["major", "notable", "minor"]),
  lifecycle: z.enum(["announced", "preview", "ga", "deprecated", "retired"]).optional(),
  audience: z.array(z.enum([...])).default([]),
  companies: z.array(z.string()).default([]),
  products: z.array(z.string()).default([]),
  models: z.array(z.string()).default([]),
  concepts: z.array(z.string()).default([]),
  summary: z.string().max(400),
  whyItMatters: z.string().max(300),
  confidence: z.number().min(0).max(1),
  evidence: z.array(z.string()).max(5),
});
```

### Tiered classification

1. **Rules pass** — regex/keyword signals for obvious cases (`launches`, `introducing`, `GA`, `pricing`, `deprecat`, `paper`, `arXiv`).
2. **Small model pass** — classify all items with a fast, cheap model.
3. **Escalation** — if `confidence < 0.7` or `impact = major`, re-run with a larger model.
4. **Human review** — `major` items and low-confidence items go to the review queue.

### Product and feature tracking

For launches, extract:

- `company`, `product`, `model`, `version`
- `launchType`: new model / new product / new feature / API / pricing / availability / deprecation
- `availability`: waitlist / preview / GA / region-limited
- `pricing`: free / paid / usage-based / unknown
- `platforms`: web / mobile / API / IDE / cloud
- `benchmarks`: claimed benchmark names and scores (with "claimed" label)

This enables a **product timeline** per company: what shipped, when, and what changed. It also lets you show "new since your last visit."

### News → curriculum mapping

For each item, map to 1–3 concepts/lessons:

```
item embedding + entities
  → candidate concepts/lessons (vector search)
  → LLM rerank with rationale
  → store links with confidence
```

Example mappings:

| News | Concepts | Lessons |
|---|---|---|
| New reasoning model | Reasoning, RL, evals, inference cost | "How reasoning models work", "Evaluating LLMs" |
| Coding agent update | Agents, tool use, context management, MCP | "Building coding agents", "Context engineering" |
| New video model | Diffusion, multimodal, safety | "Diffusion models", "Multimodal systems" |
| New GPU | Training/inference, throughput, memory bandwidth | "AI infrastructure economics" |
| Pricing change | Unit economics, caching, batching | "Cost-aware AI architecture" |
| Safety incident | Alignment, red teaming, guardrails | "AI safety in production" |

---

## 8. Dedupe and story clustering

### Exact dedupe

- Canonical URL hash.
- Title hash after normalization.

### Near-duplicate detection

- Title trigram Jaccard ≥ 0.6.
- Embedding cosine similarity ≥ 0.85.
- Entity overlap: same company + product/model within 72 hours.
- Optional LLM check for ambiguous pairs.

### Story clusters

- Cluster items that describe the same event.
- Choose a representative:
  1. Official source (tier 1, `official = true`).
  2. Highest tier.
  3. Earliest published.
  4. Most complete summary.
- Store `cluster_id` on every item.
- UI shows the primary item and "also covered by" links.
- Daily edition selects one item per cluster.

### Cluster quality checks

- Precision/recall on a labeled pair set.
- False-merge rate (different launches merged).
- False-split rate (same launch split).
- Human review for major clusters.

---

## 9. Ranking and impact

### Impact score

```
impact = 0.30 * source_tier_score
       + 0.20 * novelty
       + 0.20 * entity_prominence
       + 0.15 * category_importance
       + 0.10 * community_signal
       + 0.05 * recency
```

- **source_tier_score:** tier 1 = 1.0, tier 2 = 0.7, tier 3 = 0.4.
- **novelty:** first time seeing this entity/feature; decay if repeated.
- **entity_prominence:** tier-1 company/model, major product.
- **category_importance:** model release > minor docs update.
- **community_signal:** HN points, HF trending, GitHub stars velocity.
- **recency:** exponential decay.

### Edition selection

- One item per cluster.
- At least one item per major domain when available.
- Cap per company (e.g., max 2 per edition).
- Diversity via MMR across domains and modalities.
- Separate "Top story" from "Also notable."

---

## 10. AI lead section in the main daily edition

AI news is the first section of the one daily edition, not a separate edition or page. The edition is composed as:

1. **Today in AI** — 5–8 items, sub-grouped into Research, Models, Coding, Content, Agents, Infrastructure, Enterprise, Safety/Policy/Open Source.
2. **Engineering & systems** — 3–5 items from the non-AI feeds.
3. **Company of the day** — global impact company.
4. **Concept of the day** — linked to a top AI story.
5. **Interview question of the day**.
6. **What to learn today** — 1 concept + 1 drill + 2 lessons.
7. **Also worth reading** — optional overflow.

The AI section is always first and visually dominant. The rest of the edition prevents the product from becoming a pure AI news feed.

### AI sub-sections

| Sub-section | What goes here |
|---|---|
| Research | Papers, benchmarks, methods, datasets |
| Models & training | New models, evals, fine-tuning, reasoning |
| Coding & developer tools | Copilots, agents, IDEs, APIs, code review |
| Content creation | Text, image, video, audio, design |
| Agents & automation | Tool use, MCP, workflows, computer use |
| Infrastructure & hardware | Chips, inference, serving, data centers |
| Enterprise & productivity | Enterprise AI, search, docs, meetings |
| Safety, policy & open source | Regulation, incidents, OSS releases |

### Item format

```
Headline
Source · date · 2 min read
2–3 sentence summary
Why it matters: 1–2 sentences
Tags: Model release · Multimodal · Major
Learn this: Concept → Lesson
Also covered by: 4 sources
```

### Selection rules

- One item per story cluster.
- Cap per company (max 2 per edition).
- At least one item per AI sub-section when available.
- Reserve slots for non-AI engineering/systems content.
- If AI news is slow, do not pad with minor releases; expand the non-AI sections instead.

### Editorial workflow

- AI drafts the section and item summaries.
- Editor reviews/approves.
- Auto-publish only if all items are tier-1 official and confidence is high; otherwise require review.
- Corrections are tracked.

---

## 11. Curriculum integration

### Stable spine, living layer

| Layer | Changes | Cadence | Review |
|---|---|---|---|
| **Spine** — lesson body, prerequisites, objectives | Rare | Weekly/monthly | Required |
| **Living layer** — "In the news", examples, drills, links | Frequent | Daily | Automated + spot-check |
| **Examples** — new model/tool references | Frequent | Daily/weekly | Automated + spot-check |
| **Curriculum changelog** | Append-only | Daily | Automated |

This preserves stable URLs and trust while keeping the curriculum current.

### Daily updates

- **"In the news"** on each lesson: recent news linked to that lesson.
- **Concept of the day** tied to a top story.
- **Design drill of the day** generated from the news and mapped to a lesson.
- **"What changed"** note when a news item affects a lesson (e.g., pricing, API, model capabilities).
- **New examples** added to lessons when a company ships something relevant.

### Weekly updates

- One new lesson or case study.
- Curriculum changelog entry.
- Review of stale lessons flagged by the freshness audit.
- Source/taxonomy review.

### Monthly updates

- Coverage gap analysis: news topics vs curriculum concepts.
- Prerequisite graph review.
- Global company/source balance review.
- Full freshness audit (deprecated models, old pricing, dead links).

### Stale-content detection

Scan lessons for:

- Deprecated model names and APIs.
- Old pricing and limits.
- Dead links.
- Benchmarks that are no longer meaningful.
- References to features that changed.

Flag with `content_freshness_flags` and enqueue for review.

### Curriculum suggestions

Use news trends to propose:

- New lessons ("MCP for tool-using agents").
- New case studies ("Design a coding agent").
- New drills.
- New company profiles.

All suggestions go to a review queue. No auto-publish.

---

## 12. Update cadence

| Cadence | What updates |
|---|---|
| Every 15–30 min | Tier-1 AI sources; breaking news |
| Hourly | Tier-2 press; feed caches |
| Every 6 hours | Research sources |
| Daily 05:00 UTC | Select AI section candidates + draft edition briefing |
| Daily 05:30 UTC | Publish main daily edition (AI lead section first) |
| Daily 06:00 UTC | Curriculum living layer, news→lesson links, daily drill |
| Weekly | New lesson/case study, changelog, stale review |
| Monthly | Freshness audit, coverage gaps, source/taxonomy review |
| Quarterly | Curriculum coverage and global balance review |

### Freshness SLAs

- Tier-1 source stale > 2 hours → alert.
- Daily edition missing by 06:00 UTC → alert + fallback to the previous edition.
- Curriculum "In the news" older than 7 days → hide or refresh.
- Lesson not reviewed in 12 months → flag.

---

## 13. Data model additions

Extend `articles`:

| Column | Purpose |
|---|---|
| `kind` | `news`, `research`, `product`, `analysis` |
| `source_tier` | 1–3 |
| `official` | Boolean |
| `content_types_json` | Multi-label taxonomy |
| `domains_json` | Multi-label taxonomy |
| `modalities_json` | Multi-label taxonomy |
| `impact` | major/notable/minor |
| `lifecycle` | announced/preview/ga/deprecated/retired |
| `audience_json` | Multi-label |
| `entities_json` | Companies, products, models, versions |
| `cluster_id` | Story cluster |
| `impact_score` | Ranking |
| `why_it_matters` | Generated, reviewed |
| `key_takeaways_json` | Generated, reviewed |
| `embedding_id` | Vectorize ID |
| `ai_job_id` | Provenance |
| `review_status` | pending/approved/rejected |

New tables:

| Table | Purpose |
|---|---|
| `news_clusters` | Story cluster metadata |
| `news_cluster_items` | Cluster membership |
| `news_entities` | Normalized companies/products/models |
| `news_item_entities` | Item ↔ entity links |
| `lesson_news_links` | Lesson ↔ news |
| `concept_news_links` | Concept ↔ news |
| `curriculum_updates` | Changelog |
| `content_freshness_flags` | Stale content |
| `edition_sections` | Section ordering within an edition (AI lead first) |
| `user_follows` | Followed companies/topics |

Reuse `ai_jobs` for provenance, cost, and review status. Reuse `editions` and `edition_items`; `edition_items.section` identifies the AI sub-section or non-AI section.

---

## 14. API additions

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/v1/news` | Filter by domain, type, company, modality, impact, date |
| `GET` | `/v1/news/latest` | Latest AI items for the edition's live strip |
| `GET` | `/v1/news/:id` | Item detail |
| `GET` | `/v1/news/clusters/:id` | Story cluster + coverage |
| `GET` | `/v1/editions/:date/sections/:section` | Section slice (e.g. `ai`) |
| `GET` | `/v1/lessons/:slug/news` | News linked to a lesson |
| `GET` | `/v1/concepts/:slug/news` | News linked to a concept |
| `GET` | `/v1/companies/:slug/news` | News about a company |
| `GET` | `/v1/curriculum/changelog` | Curriculum updates |
| `GET` | `/v1/topics/:slug` | Topic hub |
| `GET` | `/v1/me/follows` | Followed entities |
| `POST` | `/v1/me/follows` | Follow/unfollow |

---

## 15. UI

### Public pages

- `/` — the main daily edition. **Today in AI** is the first section, followed by Engineering & systems, company/concept/question, and "What to learn today."
- `/archive` — all editions. Filter by AI sub-section (Research, Coding, Content, etc.), company, content type, modality, impact, date.
- `/archive/[date]` — a past edition, same structure as today.
- `/stories/[clusterId]` — full story with primary source and "also covered by."
- `/companies/[slug]` — company timeline, including AI launches.
- `/learn/[path]/[lesson]#in-the-news` — living lesson layer.
- `/curriculum/changelog` — what changed.
- `/topics/[slug]` — optional topic hubs (e.g. `ai`, `coding-agents`); these are archive views, not a separate AI product.

There is **no separate `/ai` hub**. AI is the lead section and a filter, not a destination.

### UX details

- "New since your last visit" badge on the AI section.
- A small "Latest AI updates" strip on the edition page that refreshes hourly; the daily edition remains canonical.
- "Follow" buttons on companies/topics.
- "Learn this" links on every news item.
- Reading time and source tier.
- "Why it matters" collapsed by default on mobile.
- Save/bookmark any item.
- Search across news and curriculum.

---

## 16. Prompts and schemas

Prompts live in `packages/ml/prompts/`:

| Prompt | Output | Review |
|---|---|---|
| `classify-news/v1` | Taxonomy + entities + confidence | Spot-check |
| `summarize-news/v1` | 2–3 sentences | Required for major |
| `why-it-matters/v1` | 1–2 sentences | Required for major |
| `cluster-news/v1` | Same-event decision | Spot-check |
| `briefing/v1` | Sectioned briefing with citations | Required |
| `news-to-concept/v1` | Concept/lesson links + rationale | Spot-check |
| `daily-drill/v1` | Design/quiz prompt | Required |
| `stale-content/v1` | Freshness flags | Required |

Every prompt has input/output Zod schemas, a version, and an eval set.

---

## 17. Quality and evaluation

| Area | Metric | Target |
|---|---|---|
| Classification | Macro F1 | ≥ 0.8 |
| Entity extraction | Precision/recall | ≥ 0.85 / ≥ 0.8 |
| Dedupe | Precision/recall | ≥ 0.9 / ≥ 0.8 |
| Clustering | False merge/split rate | < 5% |
| Summaries | Human acceptance | ≥ 70% |
| AI section | Editor acceptance | ≥ 70% |
| News→lesson | Relevance (human) | ≥ 80% |
| Freshness | Stale lessons flagged | 100% of known stale |
| Latency | Ingest → visible | < 15 min for tier 1 |
| Cost | Per 1k items | Track and budget |

### Evaluation sets

- 500 labeled news items for classification.
- 200 duplicate/non-duplicate pairs for dedupe.
- 100 news→lesson mappings for relevance.
- 30 editions for editorial quality.

---

## 18. Cost model (rough)

Assumptions: 1,000 items/day, 20% need summaries, 5% are major.

| Task | Volume | Model | Est. cost |
|---|---|---|---|
| Fetch/parse | 1,000/day | Workers | ~$1–5/mo |
| Classification | 1,000/day | Small model | ~$5–20/mo |
| Summaries | 200/day | Larger model | ~$10–40/mo |
| Embeddings | 1,000/day | Small embedding model | ~$1–5/mo |
| Briefing | 1/day | Larger model | ~$5–15/mo |
| Curriculum mapping | 1,000/day | Small model | ~$5–15/mo |
| **Total** | | | **~$30–100/mo** |

Controls: cache by content hash, batch embeddings, classify with rules first, escalate only ambiguous items, cap summaries to major/notable items, and use AI Gateway caching.

---

## 19. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Noise and volume | Strong dedupe/clustering, impact ranking, daily edition instead of infinite feed |
| LLM misclassification | Rules first, confidence thresholds, human review for major items, labeled eval set |
| Hallucinated summaries | Source-grounded prompts, citation checks, review queue |
| Duplicate stories | Embedding + entity + time-window clustering, one representative per cluster |
| Source bias | Tiered sources, global coverage review, include official primary sources |
| Paywalls/ToS | Respect robots/ToS, link out, summaries only, no full-text mirroring |
| Curriculum churn | Stable spine + living layer; weekly/monthly review; versioned lessons |
| Cost overrun | Small models, caching, quotas, budget alerts |
| Feed fragility | Per-source isolation, retries, health dashboard, auto-disable |
| Overwhelming users | Default to AI lead section + top stories; progressive disclosure |

---

## 20. Phased rollout

### Phase 1 — Signal foundation (1–2 weeks)

- Source registry with 30–50 sources.
- Scheduler + fetcher workers.
- Normalization + exact dedupe.
- Rule-based categories (domain, content type).
- AI lead section in the main daily edition with basic filters.

**Exit:** 95% source success; no duplicate URLs; basic categories visible.

### Phase 2 — Intelligence (2–3 weeks)

- LLM classification + entity extraction.
- Embeddings + semantic dedupe.
- Story clustering.
- Impact scoring.
- Review queue for major items.

**Exit:** classification F1 ≥ 0.8; cluster false-merge < 5%.

### Phase 3 — Daily edition with AI lead section (1–2 weeks)

- Edition generator with AI lead section and sub-sections.
- Editorial review/publish flow.
- Archive + OG pages.
- "What to learn" links.

**Exit:** 70% editor acceptance; edition publishes daily with AI first.

### Phase 4 — Living curriculum (2–3 weeks)

- News→lesson/concept links.
- "In the news" sections.
- Daily concept + drill.
- Curriculum changelog.
- Freshness flags.

**Exit:** 80% link relevance; stale content flagged; no broken lesson URLs.

### Phase 5 — Personalisation and distribution (2 weeks)

- Follow companies/topics.
- Personalised edition with AI lead section.
- Weekly digest.
- Alerts for major launches.

**Exit:** follow feature used by ≥ 20% of active users; digest open rate tracked.

### Phase 6 — Continuous improvement

- Coverage gap analysis.
- Curriculum suggestions.
- Taxonomy/source review.
- Cost and quality dashboards.

---

## 21. Open decisions

| # | Decision | Recommendation |
|---|---|---|
| 1 | AI news placement | **Decided:** merged into the main daily edition as the lead section; no separate `/ai` hub |
| 2 | How many sources at launch? | 40–60 tier-1/2 sources, then expand |
| 3 | Auto-publish AI sections? | No; human review for v1 |
| 4 | Which model for classification? | Small Workers AI model first; escalate ambiguous/major items to Claude/GPT |
| 5 | Include paywalled sources? | Link out only; do not scrape paywalled content |
| 6 | How often to update curriculum? | Daily living layer, weekly lesson/case study, monthly audit |
| 7 | How aggressive is clustering? | Conservative at first; false merges are worse than false splits |
| 8 | Do we show minor releases? | Only if they affect APIs, pricing, or capabilities; otherwise hide by default |
| 9 | How do we handle breaking news? | Hourly "Latest AI updates" strip on the edition page; the daily edition remains canonical |
| 10 | What is the success metric? | AI section read-through + news→lesson click-through + daily edition return rate |

---

## 22. Recommendation

Build this in the order above, but **do not start with the edition layout**. Start with the source registry, fetcher, and dedupe. The AI lead section is only as good as the signal underneath it. Keep the curriculum's core stable — the daily layer should make lessons feel alive, not make them unstable.
