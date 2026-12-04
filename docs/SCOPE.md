# Engineer Daily — Product Scope

> **Implementation status:** Planning document. Requirements marked as
> "automatically published" are currently gated behind human review in
> production. See [`../README.md`](../README.md) for current behavior.

**Status:** Draft v0.1  
**Last updated:** 2026-11-21  
**Owner:** TBD

This document defines what we are building, for whom, and what "done" means. It is intentionally opinionated. Open decisions are listed at the end.

---

## 1. Vision

Engineer Daily is a **daily learning OS for software engineers**: a place to read one focused briefing, learn system design properly, study how impactful companies around the world build software, and practise for interviews — without doomscrolling.

The product is not a news aggregator. It is a **curated learning environment** where the daily feed is the habit loop and the curriculum is the reason to stay.

**One-line positioning:**  
> The daily briefing and system design curriculum for engineers who want depth, not noise.

---

## 2. Problem

Engineers who want to grow face four problems:

1. **Too much noise, too little signal.** RSS, X, newsletters, and HN produce more than anyone can read. Existing aggregators optimise for volume and clicks, not learning.
2. **System design is taught as a glossary, not a skill.** Most resources are interview cheat sheets. Learners memorise "use Kafka" without understanding tradeoffs, failure modes, or how to reason from requirements.
3. **Company knowledge is US-centric and shallow.** Engineering blogs are scattered, and most "company deep dives" are marketing profiles, not technical lessons.
4. **Learning is not retained.** People read, feel productive, and forget. There is no structured path, practice, or spaced review.

---

## 3. Target users

| Persona | Context | Primary need |
|---|---|---|
| **The interview candidate** | 2–6 YOE, preparing for system design rounds in 1–4 months | A structured path from foundations to case studies, with practice and feedback |
| **The senior engineer** | 6–12 YOE, wants depth and to stay current | High-signal reading, real architecture deep dives, and global company examples |
| **The self-taught developer** | No CS degree, strong builder, gaps in fundamentals | Prerequisite-aware explanations that connect theory to real systems |
| **The tech lead / mentor** | Guides juniors, runs design reviews | Reference material, rubrics, and shareable lessons |

**Primary persona for v1:** the interview candidate who is also a working engineer. They have 20–30 minutes a day, want a clear path, and will pay attention if the content is genuinely good.

---

## 4. Jobs to be done

1. **"Give me a focused 20-minute learning session."**  
   Show me the few things worth reading today, why they matter, and what to do next.
2. **"Teach me system design from first principles."**  
   Give me a path with prerequisites, worked examples, tradeoffs, failure modes, and practice.
3. **"Show me how real companies build things."**  
   Include companies from anywhere in the world, with evidence of impact and technical depth.
4. **"Help me retain what I learn."**  
   Track progress, quiz me, schedule reviews, and show my weak areas.
5. **"Let me find the right thing quickly."**  
   Search across articles, lessons, concepts, and companies, with semantic understanding.

---

## 5. Product principles

1. **Depth over volume.** Five excellent items beat fifty mediocre ones.
2. **Editorial judgment over engagement optimisation.** No infinite feed, no rage bait, no dark patterns.
3. **Global by default.** Company coverage must include Africa, LATAM, South Asia, Southeast Asia, East Asia, Europe, the Middle East, and Oceania — not just Silicon Valley.
4. **Learn by doing.** Every concept has an exercise, a design drill, or an interview prompt.
5. **Show provenance.** Every factual claim links to a source. AI-generated content is labelled and reviewed.
6. **Respect attention.** No autoplay, no notification spam, no streak guilt.
7. **Own your progress.** Anonymous by default, exportable, syncable with an optional account.
8. **Degrade gracefully.** If feeds or AI fail, the site still works and the last good edition is served.

---

## 6. Scope

### In scope for v1

- Daily edition led by an AI news section, plus engineering/systems articles, an original briefing, and company/concept/question of the day.
- Durable archive of every edition.
- System design curriculum: paths, lessons, case studies, drills, quizzes.
- Global company directory with impact evidence and sources.
- Interview question bank and mock-interview practice.
- Global search (keyword + semantic).
- Bookmarks, notes, highlights, reading history, streaks.
- Optional accounts and cross-device sync.
- Editorial/admin tools for feed health, curation overrides, and content review.
- Newsletter and RSS distribution.
- AI-assisted enrichment with human review.
- Production-grade security, observability, testing, and CI/CD.

### Out of scope for v1

- Social features: comments, follows, likes, DMs, user profiles.
- User-generated content or community contributions.
- Native mobile apps (responsive web + PWA only).
- Live cohorts, classes, or mentorship.
- Payments, subscriptions, or job board.
- Online coding judge / LeetCode-style execution.
- Video hosting.
- Full-text mirroring of third-party articles.
- Multi-language UI (English-first; content may include global sources).

---

## 7. Functional requirements

### E1 — Daily edition

| ID | Requirement | Acceptance criteria |
|---|---|---|
| FR-DAILY-01 | Generate a daily edition automatically | Runs at 05:30 UTC; edition is published atomically and visible via API/UI |
| FR-DAILY-02 | Curate the AI lead section | 5–8 AI items, at least 3 AI sub-sections, no near-duplicate titles or story clusters, no item older than 72 hours |
| FR-DAILY-02b | Include non-AI engineering content | 3–5 engineering/systems items so the edition is not AI-only |
| FR-DAILY-02c | Cluster duplicate coverage | One story per cluster; primary source plus "also covered by" links |
| FR-DAILY-02d | Keep AI news fresh | Tier-1 sources refreshed every 15–30 minutes; the edition uses the latest available items |
| FR-DAILY-03 | Write an original editor's briefing | 300–500 words, synthesises the day's items, every claim cites an included source |
| FR-DAILY-04 | Include company, concept, and interview question of the day | Deterministic daily rotation with no repeats within a cycle |
| FR-DAILY-05 | Fall back safely | If curation fails or produces < 5 items, serve the most recent published edition with a non-blocking notice |
| FR-DAILY-06 | Archive every edition | Browsable by date; edition pages are permanent and SEO-indexable |
| FR-DAILY-07 | Allow editorial override | Admin can pin, exclude, reorder, or replace items before or after publish |
| FR-DAILY-08 | Respect the user's timezone | "Today" is based on the user's timezone, with UTC as the canonical storage date |

### E2 — Articles and archive

| ID | Requirement | Acceptance criteria |
|---|---|---|
| FR-ART-01 | Ingest RSS, Atom, and JSON Feed | All configured source types parse; malformed feeds fail in isolation |
| FR-ART-02 | Normalise articles | Title, author, source, canonical URL, published date, summary, tags, read time, thumbnail |
| FR-ART-03 | Respect copyright | Store metadata and a 2–4 sentence summary only; never mirror full article text unless licensed |
| FR-ART-04 | Classify and tag | Category, topic tags, language, difficulty estimate |
| FR-ART-05 | Deduplicate | Canonical URL exact match + semantic/title similarity; one canonical article per story |
| FR-ART-06 | Track source health | Last success, last error, error count, stale status; auto-disable after repeated failures |
| FR-ART-07 | Paginate and filter | Archive by category, tag, source, date, and search query |
| FR-ART-08 | Show related content | 2–4 related articles, concepts, or companies per item |
| FR-ART-09 | Multi-axis AI classification | Every AI item tagged by domain, content type, modality, impact, lifecycle, and audience |
| FR-ART-10 | Extract AI entities | Company, lab, product, model, version, benchmark, with confidence |
| FR-ART-11 | Support AI source adapters | RSS/Atom/JSON, sitemap, HTML changelog, GitHub releases, Hugging Face, arXiv, HN |
| FR-ART-12 | Track product/feature lifecycle | announced/preview/GA/deprecated/retired; product timeline per company |

### E3 — System design curriculum

| ID | Requirement | Acceptance criteria |
|---|---|---|
| FR-CUR-01 | Provide learning paths | At least: "System Design Foundations", "Interview-Ready System Design", "AI Infrastructure" |
| FR-CUR-02 | Model prerequisites | Every lesson declares prerequisites; graph is acyclic; CI fails on cycles or missing references |
| FR-CUR-03 | Include case studies | Each case study follows the standard contract: requirements, estimation, API, data model, design, deep dives, failure modes, tradeoffs, rubric |
| FR-CUR-04 | Include practice | Each lesson has at least one exercise, design drill, or interview prompt |
| FR-CUR-05 | Track progress | Not started / in progress / completed / mastered per lesson and path |
| FR-CUR-06 | Schedule review | Spaced-repetition queue for concepts and questions |
| FR-CUR-07 | Support different levels | Every lesson states its level and expected background |
| FR-CUR-08 | Show review metadata | `lastReviewedAt`, `reviewedBy`, sources, and version on every lesson |

### E4 — Global company directory

| ID | Requirement | Acceptance criteria |
|---|---|---|
| FR-COMP-01 | Browse companies | Filter by region, country, sector, impact type, stage, and tech stack |
| FR-COMP-02 | Show a deep profile | Impact thesis, what they built, hard engineering problems, stack, OSS, talks/papers, key metrics |
| FR-COMP-03 | Evidence impact | At least 2 independent sources and a `lastVerifiedAt` date per company |
| FR-COMP-04 | Global coverage | At least 6 regions represented at launch; no single country > 40% of profiles |
| FR-COMP-05 | Connect to learning | Link companies to related concepts, lessons, and articles |
| FR-COMP-06 | Keep fresh | Profiles reviewed every 6 months; stale profiles flagged in admin |

### E5 — Interview preparation

| ID | Requirement | Acceptance criteria |
|---|---|---|
| FR-INT-01 | Provide a question bank | Types: system design, distributed systems, debugging, behavioral; difficulty: easy/medium/hard |
| FR-INT-02 | Filter and search | By type, difficulty, company, concept, and tag |
| FR-INT-03 | Show hints and rubrics | Every question has a hint and an evaluation rubric |
| FR-INT-04 | Run mock interviews | AI interviewer asks follow-ups, tracks time, and produces a transcript |
| FR-INT-05 | Give rubric-based feedback | Strengths, gaps, and next lessons to study |
| FR-INT-06 | Track weak areas | Dashboard of concepts/questions with low scores |

### E6 — Search and discovery

| ID | Requirement | Acceptance criteria |
|---|---|---|
| FR-SRCH-01 | Global search | Searches articles, lessons, concepts, companies, and questions |
| FR-SRCH-02 | Filter results | By type, category, level, region, and date |
| FR-SRCH-03 | Semantic search | Natural-language queries return relevant results even without exact keywords |
| FR-SRCH-04 | Related content | Every entity page suggests 2–4 related items |
| FR-SRCH-05 | Topic hubs | Curated landing pages for major topics (e.g. "Distributed Systems", "Payments at Scale") |

### E7 — Progress and personalisation

| ID | Requirement | Acceptance criteria |
|---|---|---|
| FR-PROG-01 | Work without an account | Progress persists locally; no login wall |
| FR-PROG-02 | Track streaks | Timezone-aware daily streak with grace for missed days |
| FR-PROG-03 | Bookmark anything | Articles, lessons, concepts, companies, questions |
| FR-PROG-04 | Take notes and highlights | Notes attach to any entity; highlights attach to lessons |
| FR-PROG-05 | Onboard the user | Role, experience level, interests, goals, daily time budget |
| FR-PROG-06 | Personalise the edition | Ranking blends interests, level, freshness, quality, and diversity |
| FR-PROG-07 | Sync across devices | Optional account merges anonymous progress and syncs it |

### E8 — Accounts and identity

| ID | Requirement | Acceptance criteria |
|---|---|---|
| FR-AUTH-01 | Make accounts optional | All read and progress features work anonymously |
| FR-AUTH-02 | Support low-friction sign-in | Magic link and/or OAuth (GitHub, Google) |
| FR-AUTH-03 | Respect data rights | Export and delete all user data on request |
| FR-AUTH-04 | Separate admin access | Admin routes require Cloudflare Access and a role check |

### E9 — Editorial and admin

| ID | Requirement | Acceptance criteria |
|---|---|---|
| FR-ADM-01 | Feed health dashboard | Per-source status, last success, error rate, article volume |
| FR-ADM-02 | Curation overrides | Pin, exclude, reorder, edit briefing, replace items |
| FR-ADM-03 | Content review queue | AI-drafted summaries, briefings, and profiles require approval |
| FR-ADM-04 | Publish and unpublish | Changes are versioned and auditable |
| FR-ADM-05 | Audit log | Who changed what, when |
| FR-ADM-06 | AI job monitoring | Job status, model, prompt version, cost, failures |

### E10 — Distribution

| ID | Requirement | Acceptance criteria |
|---|---|---|
| FR-DIST-01 | Weekly newsletter | Digest of the week's best content with links |
| FR-DIST-02 | RSS feed | Public RSS for editions and lessons |
| FR-DIST-03 | Shareable pages | OG/Twitter cards and canonical URLs for every public page |
| FR-DIST-04 | Installable PWA | Offline reading of saved content and a web app manifest |

### E11 — ML features

| ID | Requirement | Acceptance criteria |
|---|---|---|
| FR-ML-01 | Generate embeddings | Every article, lesson, concept, and company has an embedding |
| FR-ML-02 | Semantic deduplication | Duplicate stories are clustered even when titles differ |
| FR-ML-03 | Summarise articles | 2–4 sentence summary + key takeaways, reviewed before publish |
| FR-ML-04 | Classify and tag | Multi-label topic classification with confidence |
| FR-ML-05 | Semantic search | Hybrid keyword + vector search with filters |
| FR-ML-06 | Recommend content | Personalised and related-content recommendations |
| FR-ML-07 | RAG assistant | Answers questions with citations to lessons/articles |
| FR-ML-08 | Mock interview | Conversational interviewer with rubric feedback |
| FR-ML-09 | Store provenance | Every AI output stores model, prompt version, timestamp, and review status |
| FR-ML-10 | Keep humans in the loop | No AI-generated editorial content publishes without review |

---

## 8. Non-functional requirements

| ID | Requirement | Target |
|---|---|---|
| NFR-PERF-01 | Page load | LCP < 2.5s on a mid-range mobile device over 4G |
| NFR-PERF-02 | API latency | P95 < 300ms for cached reads; P95 < 800ms for uncached |
| NFR-PERF-03 | Search latency | P95 < 500ms |
| NFR-AVAIL-01 | Availability | 99.9% monthly for public pages and API |
| NFR-SCALE-01 | Scale | 100k MAU without re-architecture; design for 1M |
| NFR-SEC-01 | Security | OWASP Top 10 mitigated; dependency scanning in CI |
| NFR-SEC-02 | Abuse prevention | Rate limits per IP/session; AI endpoints have stricter quotas |
| NFR-PRIV-01 | Privacy | GDPR/CCPA-ready; no PII in logs; consent for analytics |
| NFR-A11Y-01 | Accessibility | WCAG 2.2 AA |
| NFR-SEO-01 | Discoverability | SSR/prerender, sitemap, robots.txt, structured data, canonical URLs |
| NFR-OBS-01 | Observability | Structured logs, error tracking, metrics, alerts, cron heartbeat |
| NFR-DATA-01 | Durability | Daily D1 backups to R2; 30-day retention; restore drill |
| NFR-COST-01 | Cost | < $50/month at 10k MAU; < $200/month at 100k MAU |
| NFR-MAINT-01 | Maintainability | CI on every PR: lint, typecheck, tests, content validation, build |
| NFR-CONTENT-01 | Freshness | Feeds < 2h stale; company profiles reviewed every 6 months; lessons every 12 months |

---

## 9. Content standards

1. **Attribution.** Every external article links to the original source and author.
2. **No full-text mirroring.** Summaries and commentary only, unless the content is licensed or public domain.
3. **Sources.** Every company profile, lesson, and factual claim includes primary sources.
4. **Review.** Editorial content has `reviewedBy` and `lastReviewedAt`; AI drafts are marked `draft`.
5. **AI transparency.** AI-assisted content is labelled; users can see what was generated and what was reviewed.
6. **Corrections.** A public corrections policy and a way to report errors.
7. **Global representation.** Company and source coverage is reviewed quarterly for regional balance.
8. **Reading level.** Lessons target a senior-engineer audience but define jargon on first use.
9. **Accessibility.** Transcripts for talks, alt text for diagrams, semantic headings.
10. **No engagement bait.** No clickbait titles, fake urgency, or infinite scroll.

---

## 10. Success metrics

**North star:** weekly active learners who complete at least one lesson **or** read at least three articles.

| Category | Metric | Target (first 6 months) |
|---|---|---|
| Activation | % of new users who read 1 article + open 1 lesson in first session | ≥ 40% |
| Retention | D7 / D30 return rate | ≥ 25% / ≥ 12% |
| Engagement | Median learning minutes per week | ≥ 30 |
| Learning | Lesson completion rate | ≥ 50% |
| Learning | Quiz/self-assessment completion | ≥ 30% of lesson completers |
| Content | Daily edition publish success | ≥ 99% |
| Content | Feed success rate | ≥ 95% |
| Content | AI section read-through (open ≥ 1 item) | ≥ 50% of edition readers |
| Content | AI story cluster precision | ≥ 90% |
| Search | Zero-result rate | < 10% |
| ML | AI draft acceptance rate after review | ≥ 70% |
| ML | Citation validity on generated edition briefings | ≥ 95% |
| Cost | Infrastructure cost per active user | < $0.01 |

---

## 11. Assumptions

- Solo developer or very small team.
- Cloudflare is the hosting platform (Workers, D1, R2, KV, Queues, Vectorize).
- TypeScript end-to-end.
- English-first content, global sources.
- Initial budget: free tier or < $50/month.
- Content is a mix of curated links and original curriculum.
- AI news is the lead section of the daily edition; system design remains the flagship differentiator.
- No social features in v1.

---

## 12. Decisions

| # | Decision | Status | Why |
|---|---|---|---|
| D1 | Primary audience | Mid-to-senior engineers preparing for system design | Clearest willingness to read deeply and pay for depth |
| D2 | Frontend framework | **Decided:** Astro + React islands | Best fit for content-heavy, SEO-driven site with interactive islands |
| D3 | Accounts | **Decided:** anonymous-first, optional sync | Removes signup friction; still enables retention features |
| D4 | Content depth | Original curriculum + curated links | Links alone are a commodity; original lessons create a moat |
| D5 | Auth provider | **Decided:** Better Auth on D1 | Cheap and portable; no vendor lock-in |
| D6 | Search | D1 FTS5 + Vectorize hybrid | Avoids a separate search service at this scale |
| D7 | AI provider | **Decided:** Workers AI for embeddings/classification; Anthropic/OpenAI for generation | Balances cost and quality |
| D8 | Monetisation | None in v1 | Focus on quality and retention first |
| D9 | Brand/domain | Keep "Engineer Daily" for now | Avoid bikeshedding before launch |
| D10 | AI news placement | **Decided:** lead section of the main daily edition; no separate `/ai` hub | Keeps one daily habit and reflects that AI news is the most relevant signal |
| D11 | AI section auto-publish | Human review for v1 | Accuracy and trust matter more than speed at launch |
| D12 | Content authoring | **Decided:** Git-backed MDX/JSON | Versioned, reviewable; AI can draft PRs; no CMS cost |
| D13 | v1 launch focus | **Decided:** AI news + daily edition first | Ships the strongest daily habit early; curriculum follows |

---

## 13. Milestones

| Milestone | Deliverable | Exit criteria |
|---|---|---|
| M0 | Scope and architecture approved | This document + architecture + ML plan + AI news plan reviewed |
| M1 | Foundation | Content schemas, D1, archive, search, CI, observability |
| M2 | AI news lead section | 40–60 sources, multi-axis categorization, story clustering, daily edition with AI first |
| M3 | Curriculum v1 | 20 lessons + 5 case studies + 3 learning paths, reviewed |
| M4 | Companies v1 | 50 global company profiles with sources |
| M5 | Accounts and personalisation | Optional auth, sync, onboarding, personalised edition |
| M6 | ML v1 | Embeddings, semantic search, reviewed summaries, recommendations |
| M7 | Production launch | Security, a11y, SEO, backups, runbooks, load test |

---

## 14. Definition of done for v1

- A new visitor can land on the site, understand the value in 5 seconds, and read a complete daily edition without signing up.
- A learner can follow a system design path from foundations to at least one full case study, with progress saved.
- A reader can find any past edition, article, company, or lesson via search.
- An editor can publish an edition, fix a bad item, and see feed health without touching code.
- The site survives a feed outage, an AI provider outage, and a D1 read error without going blank.
- All public pages pass WCAG 2.2 AA, have OG metadata, and are indexable.
- CI blocks broken content, broken types, and broken tests.
- Backups restore successfully in a drill.
