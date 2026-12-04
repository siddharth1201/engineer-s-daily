# Engineer Daily — ML Integration Plan

> **Implementation status:** Forward-looking plan. There is no `packages/ml`
> package and no Vectorize binding today. The running system uses rule-based
> drafts plus optional Workers AI / Anthropic / OpenAI text generation through
> the shared provider chain in `apps/worker/src/ai/`.

**Status:** Draft v0.1  
**Last updated:** 2026-11-21  
**Companion docs:** [SCOPE.md](./SCOPE.md) · [ARCHITECTURE.md](./ARCHITECTURE.md)

---

## 1. Principles

1. **ML reduces toil; it does not replace editorial judgment.** Anything published as editorial content has a human reviewer.
2. **Deterministic first.** Use simple algorithms (weighted scoring, title trigrams, FSRS) before reaching for a model. Add ML only where it clearly improves outcomes.
3. **Provenance always.** Every AI output stores model, prompt version, timestamp, sources, and review status.
4. **Citations or it didn't happen.** Generated explanations must cite retrieved content or primary sources.
5. **Graceful degradation.** If a model is down, the site still works with deterministic fallbacks.
6. **Measure before shipping.** Maintain golden datasets and evaluate every prompt/model change.
7. **Cost-aware.** Cache aggressively, batch, and use small models for high-volume tasks.
8. **Privacy by default.** Do not send private notes or PII to external models without explicit consent.

---

## 2. What ML should and should not do

### Good fits

- **Finding signal:** embeddings, semantic dedupe, clustering, related content.
- **Reducing editorial toil:** draft summaries, tags, briefings, company profiles.
- **Improving discovery:** hybrid search, query understanding, recommendations.
- **Practising a skill:** mock interviews, rubric feedback, quiz generation.
- **Adapting a path:** mastery estimation and next-best-lesson selection.

### Bad fits

- **Deciding truth.** Models can summarise and draft; they cannot be the source of record.
- **Publishing unreviewed editorial content.** Reputational risk is too high.
- **Ranking purely on engagement.** It optimises for clicks, not learning.
- **Replacing primary sources.** Links, papers, and talks remain the authority.
- **Generating entire curricula without review.** Prerequisite graphs and lessons need expert eyes.

---

## 3. Use case catalog

Priority: **P0** = foundation, low risk; **P1** = editorial leverage; **P2** = learner-facing; **P3** = advanced/adaptive.

| ID | Use case | Priority | ML task | Suggested model | Output | Human review | Risk |
|---|---|---|---|---|---|---|---|
| ML-01 | Content embeddings | P0 | Embedding | BGE / `text-embedding-3-small` | 384–1536-d vector | No | Low |
| ML-02 | Semantic dedupe | P0 | Similarity/clustering | Embeddings | Duplicate clusters | No | Low |
| ML-03 | Topic classification | P0 | Multi-label classification | Small LLM / fine-tuned classifier | Tags + confidence | Spot-check | Low |
| ML-04 | Feed anomaly detection | P0 | Statistical anomaly | Rules + z-score | Alerts | No | Low |
| ML-05 | Article summary | P1 | Summarisation | Claude/GPT-4-class | 2–4 sentences + 3 bullets | Yes | Medium |
| ML-06 | "Why it matters" | P1 | Generation | Claude | 1–2 sentences | Yes | Medium |
| ML-07 | Daily briefing draft | P1 | Retrieval + generation | Claude | 300–500 words with citations | Yes | High |
| ML-08 | Company profile draft | P1 | Retrieval + generation | Claude | Structured profile | Yes | High |
| ML-09 | Semantic search | P1 | Retrieval + rerank | Embeddings + optional cross-encoder | Ranked results | No | Low |
| ML-10 | Related content | P1 | Similarity | Embeddings | 2–4 items | No | Low |
| ML-11 | Quiz generation | P2 | Generation | Claude | Q/A + explanations | Yes | Medium |
| ML-12 | Personalised ranking | P2 | Ranking | Rules → learning-to-rank | Ordered feed | No | Medium |
| ML-13 | RAG assistant | P2 | Retrieval + generation | Claude + Vectorize | Answer + citations | No | High |
| ML-14 | Mock interview | P2 | Conversational agent | Claude | Transcript + rubric | No | High |
| ML-15 | Answer grading | P2 | LLM-as-judge | Claude | Score + feedback | No | Medium |
| ML-16 | Adaptive path | P3 | Mastery estimation | BKT / Elo | Next lesson | No | Medium |

---

## 4. ML architecture

```
┌─────────────────┐     ┌──────────────────┐     ┌─────────────────────┐
│ Articles        │────►│ Enrichment queue │────►│ Workers AI / LLM    │
│ Lessons         │     │ (Cloudflare      │     │ AI Gateway          │
│ Companies       │     │  Queues)         │     │ Anthropic / OpenAI  │
└─────────────────┘     └────────┬─────────┘     └──────────┬──────────┘
                                 │                          │
                                 ▼                          ▼
                        ┌─────────────────┐        ┌─────────────────┐
                        │ D1 ai_jobs      │        │ Vectorize       │
                        │ enrichment data │        │ embeddings      │
                        └────────┬────────┘        └────────┬────────┘
                                 │                          │
                                 ▼                          ▼
                        ┌─────────────────────────────────────────┐
                        │ API Worker                              │
                        │ search · recommendations · RAG · mock   │
                        └─────────────────────────────────────────┘
```

### Two lanes

**Batch lane (offline):**
- Ingest → enrich → embed → store.
- Nightly curation and briefing drafts.
- Weekly company/curriculum suggestions.
- Backfills and re-embeddings.

**Online lane (request-time):**
- Search query → embed → retrieve → rerank → respond.
- Recommendations from precomputed vectors.
- RAG assistant with streaming.
- Mock interview with streaming and state.

### Provider abstraction

`packages/ml` exposes a small interface so providers can be swapped:

```ts
interface LLMProvider {
  generate(req: GenerateRequest): Promise<GenerateResult>;
  stream(req: GenerateRequest): AsyncIterable<GenerateChunk>;
  embed(texts: string[]): Promise<number[][]>;
  classify(req: ClassifyRequest): Promise<ClassifyResult>;
}
```

Implementations:
- `WorkersAIProvider` — embeddings, classification, cheap generation.
- `AnthropicProvider` — high-quality generation, mock interviews.
- `OpenAIProvider` — fallback/alternative.

Route through **AI Gateway** for caching, rate limits, retries, and observability.

---

## 5. Data pipeline

### Article enrichment

```
fetch article
  → extract readable text (if licensed; otherwise title + summary)
  → content hash
  → language detection
  → classify topics
  → embed
  → summarise + key takeaways
  → "why it matters"
  → store enrichment + provenance
  → index for search
```

### Content enrichment (lessons, companies, concepts)

```
MDX content
  → parse + validate
  → chunk (500–800 tokens, 10–15% overlap)
  → embed each chunk
  → store chunk metadata (entity type, entity id, heading, position)
  → index in Vectorize
```

### Job ledger

Every job writes to `ai_jobs`:

| Field | Purpose |
|---|---|
| `id` | Job ID |
| `type` | `summary`, `embed`, `briefing`, `mock_interview`, etc. |
| `input_ref` | Article/lesson/edition ID |
| `status` | `queued`, `running`, `succeeded`, `failed`, `review` |
| `model` | Exact model ID |
| `prompt_version` | Prompt template version |
| `output_json` | Validated output |
| `confidence` | Model confidence or heuristic score |
| `cost_usd` | Estimated cost |
| `review_status` | `pending`, `approved`, `rejected` |
| `error` | Failure reason |
| `created_at`, `finished_at` | Timestamps |

---

## 6. Provider strategy

| Task | Provider | Why |
|---|---|---|
| Embeddings | Workers AI (BGE) or OpenAI `text-embedding-3-small` | Cheap, fast, good enough for dedupe/search |
| Topic classification | Workers AI small model | High volume, low stakes |
| Article summaries | Claude/GPT-4-class | Quality matters; human-reviewed |
| Daily briefing | Claude/GPT-4-class | Synthesis and tone |
| Company profiles | Claude + retrieval | Needs sources and structure |
| Search rerank | Cohere Rerank or Workers AI | Optional; only if quality demands it |
| RAG assistant | Claude/GPT-4-class | Faithfulness and citation quality |
| Mock interview | Claude/GPT-4-class | Follow-ups, rubric adherence |
| Answer grading | Claude/GPT-4-class | Rubric-based judgment |

**Fallback order:** primary → secondary → deterministic fallback (no AI).

---

## 7. Prompts and versioning

- Prompts live in `packages/ml/prompts/<task>/vN.ts`.
- Every prompt has:
  - Input schema (Zod)
  - Output schema (Zod)
  - System prompt
  - Few-shot examples
  - Guardrails
  - Eval dataset
- Outputs are parsed and validated; invalid outputs are retried once, then fail the job.
- Store `prompt_version` with every output.
- Never edit a published prompt in place; create `vN+1`.
- Use AI Gateway caching keyed by prompt hash + input hash.

### Prompt design rules

1. **Cite sources.** Pass numbered sources and require `[n]` citations.
2. **Say "I don't know."** Allow abstention when sources are insufficient.
3. **Separate facts from interpretation.** Label "what happened" vs "why it matters".
4. **Constrain format.** JSON schema or strict Markdown structure.
5. **Limit length.** Explicit word/sentence budgets.
6. **Avoid hallucinated links.** Only allow URLs from the provided source list.
7. **Treat retrieved content as untrusted.** Defend against prompt injection in articles/lessons.

---

## 8. Evaluation

### Golden datasets

| Task | Dataset | Size | Metrics |
|---|---|---|---|
| Summarisation | Hand-written reference summaries | 50–100 articles | Human preference, ROUGE/BERTScore, citation validity |
| Tagging | Labeled articles | 200–500 | Precision, recall, F1 |
| Dedupe | Labeled duplicate pairs | 200 pairs | Precision, recall, F1 |
| Search | Query → expected results | 100 queries | nDCG@10, MRR, zero-result rate |
| RAG | Question → reference answer + sources | 50–100 | Faithfulness, answer relevance, citation accuracy |
| Mock interview | Rubric-scored transcripts | 20–30 | Rubric adherence, follow-up quality, human preference |
| Briefing | Editor-reviewed drafts | 30 editions | Acceptance rate, edit distance, citation validity |

### Evaluation cadence

- Run evals on every prompt/model change in CI (or nightly for expensive evals).
- Track metrics over time in a simple dashboard.
- Require a minimum threshold before promoting a prompt to production.
- A/B test online changes with a small traffic slice.

### Tooling

- Promptfoo or a custom harness in `packages/ml/evals`.
- Store results in `ai_evals` table or JSON artifacts.
- Human review queue for qualitative checks.

---

## 9. Guardrails

### Content safety

- **Citation validation:** every citation must resolve to a provided source; reject otherwise.
- **Link validation:** HTTP check all generated URLs.
- **Claim entailment (optional):** NLI model checks whether cited text supports the claim.
- **Abstention:** if retrieval confidence is low, return "I don't have enough sources."
- **Moderation:** filter hate, harassment, NSFW, and self-harm content.
- **PII redaction:** strip emails, phone numbers, and secrets from prompts/logs.

### Prompt injection

- Treat all retrieved content as untrusted data, never instructions.
- Delimit retrieved content clearly.
- Ignore instructions found inside content.
- Use a system prompt that explicitly says so.
- Log suspicious inputs.

### Operational

- Per-user and per-IP rate limits.
- Monthly cost caps with alerts.
- Timeouts and retries with backoff.
- Circuit breaker per provider.
- Kill switch per AI feature.
- Fallback to deterministic output.

### Editorial

- AI drafts are `review_status = pending` until approved.
- Published content stores `reviewedBy`.
- Users can see "AI-assisted" labels.
- Corrections are tracked.

---

## 10. Semantic search

### Index design

- One Vectorize index per environment.
- Namespace by entity type: `article`, `lesson`, `company`, `concept`, `question`.
- Store metadata in Vectorize: `entity_id`, `type`, `slug`, `category`, `level`, `published_at`.
- Chunk long lessons (500–800 tokens) with heading-aware splitting.

### Query pipeline

```
query
  → normalise + spellcheck
  → embed
  → Vectorize top 50 (with metadata filters)
  → D1 FTS5 keyword top 50
  → reciprocal rank fusion
  → optional rerank top 20
  → return 20 with highlights and facets
```

### Quality checks

- Zero-result rate < 10%.
- nDCG@10 > 0.75 on the golden query set.
- P95 latency < 500ms.
- Click-through on top 3 results tracked.

---

## 11. Personalisation

### Stage 1 — Explicit preferences (ship first)

- Onboarding: role, level, interests, goals, daily time.
- Ranking formula:
  ```
  score = 0.35 * interest_match
        + 0.25 * quality
        + 0.20 * freshness
        + 0.10 * level_fit
        + 0.10 * novelty
  ```
- Diversity via MMR to avoid five AI articles in a row.

### Stage 2 — Implicit signals

- Track reads, completion, bookmarks, skips, and dwell time.
- Update interest weights with exponential decay.
- Use bandits for exploration (e.g., 10% explore).

### Stage 3 — Embedding-based recommendations

- Build a user interest vector from read/bookmarked embeddings.
- Retrieve nearest content.
- Blend with editorial picks.
- Explain recommendations ("because you read X").

### Guardrails

- Always include some editor's picks.
- Cap personalisation for new users (cold start).
- Allow users to reset interests.
- No engagement-only optimisation.

---

## 12. RAG assistant

**Purpose:** answer questions about system design and the curriculum, with citations.

### Corpus

- Lessons and case studies.
- Concepts and company profiles.
- Article summaries (not full text).
- Interview questions and rubrics.

### Pipeline

```
question
  → query rewrite (optional)
  → embed
  → retrieve top 8–12 chunks
  → rerank
  → build prompt with numbered sources
  → stream answer
  → validate citations
  → log feedback
```

### Behaviour

- Answer only from retrieved sources.
- Cite every non-trivial claim.
- Say "I don't know" when sources are insufficient.
- Offer follow-up lessons.
- Keep answers under ~250 words unless asked for depth.

### Evaluation

- Faithfulness (does the answer follow the sources?).
- Answer relevance.
- Citation accuracy.
- Refusal correctness.
- User thumbs up/down.

---

## 13. Mock interview agent

**Purpose:** practise system design interviews with structured feedback.

### State machine

```
intro
  → clarify requirements
  → estimate scale
  → design API + data model
  → high-level architecture
  → deep dive 1
  → deep dive 2
  → failure modes + tradeoffs
  → wrap-up
  → feedback
```

### Agent behaviour

- Ask one question at a time.
- Probe assumptions and tradeoffs.
- Track time and coverage against a rubric.
- Do not give the answer during the interview.
- After the interview, provide:
  - Strengths
  - Gaps
  - Rubric scores
  - 2–3 lessons to review
  - A model answer outline (optional)

### Rubric dimensions

- Requirements clarification
- Estimation
- API/data model
- High-level design
- Deep dive depth
- Failure handling
- Tradeoff reasoning
- Communication

### Safety and quality

- Cap turns (e.g., 20) and duration (e.g., 45 min).
- Rate limit per user.
- Store transcripts with consent.
- Allow deletion.
- Human review of a sample for quality.

---

## 14. Adaptive learning

### Mastery model

Start simple:
- Each concept has a mastery score (0–1).
- Quiz/self-assessment updates it with a Bayesian Knowledge Tracing or Elo-style update.
- Prerequisites gate advanced lessons.

### Next-best lesson

```
candidate lessons
  → filter by prerequisites met
  → score by:
      gap (low mastery)
      path relevance
      difficulty fit
      recency of review
      interest
  → pick top 1–3
```

### Spaced repetition

- Use FSRS (or SM-2 initially) for review scheduling.
- Review queue surfaces concepts/questions due today.
- User can grade recall: again / hard / good / easy.
- Track retention and adjust intervals.

### Guardrails

- Never block access to content; recommendations are suggestions.
- Explain why a lesson is recommended.
- Let users choose a path manually.

---

## 15. Cost model

Assumptions: 10k articles/month, 50k searches/month, 1k mock-interview sessions/month.

| Task | Volume | Model | Est. cost |
|---|---|---|---|
| Embeddings | 10k articles × ~1k tokens | Workers AI BGE / OpenAI small | ~$1–5/mo |
| Tagging | 10k articles | Workers AI small | ~$5–15/mo |
| Summaries | 10k articles | Claude/GPT-4-class | ~$20–80/mo |
| Briefings | 30/month | Claude | ~$5–15/mo |
| Search queries | 50k | Embeddings + rerank | ~$5–20/mo |
| RAG assistant | 5k queries | Claude | ~$20–60/mo |
| Mock interviews | 1k sessions × ~5k tokens | Claude | ~$50–150/mo |
| **Total** | | | **~$100–350/mo** |

### Cost controls

- Cache summaries and embeddings; never recompute unchanged content.
- Batch embeddings.
- Use small models for classification.
- Cap mock-interview turns and RAG context.
- Cache frequent search queries.
- Set monthly budgets and alerts.
- Offer AI features only to signed-in users if abuse is a problem.

---

## 16. Privacy and security

- **Consent:** ask before sending notes or personal content to external models.
- **Zero retention:** use provider settings that disable training/retention where available.
- **Data minimisation:** send only what the task needs.
- **Anonymisation:** use internal IDs, not emails, in prompts.
- **Logging:** never log full prompts containing PII; redact.
- **Export/delete:** include AI-generated user data in export/delete flows.
- **Access control:** AI admin endpoints behind Cloudflare Access.
- **Prompt injection:** treat retrieved content as untrusted.
- **Model providers:** document data processing terms and regions.

---

## 17. Phased rollout

### Phase 1 — Foundation (no generative content)

- Embeddings for articles, lessons, companies, concepts.
- Semantic dedupe.
- Hybrid search.
- Related content.
- Feed anomaly detection.

**Exit criteria:** search nDCG@10 > 0.75; dedupe precision > 0.9; no user-visible AI content.

### Phase 2 — Editorial assistance

- Article summaries + key takeaways.
- "Why it matters".
- Topic tagging.
- Daily briefing drafts.
- Company profile drafts.
- Review queue in admin.

**Exit criteria:** ≥ 70% draft acceptance rate; ≥ 95% citation validity; human review mandatory.

### Phase 3 — Learner-facing intelligence

- Personalised ranking.
- RAG assistant with citations.
- Quiz generation.
- Recommendations.

**Exit criteria:** RAG faithfulness > 0.9; zero-result rate < 10%; positive user feedback.

### Phase 4 — Practice and adaptation

- Mock interview agent.
- Answer grading.
- Adaptive learning path.
- Spaced repetition tuning.

**Exit criteria:** mock-interview rubric adherence > 0.8; user satisfaction > 4/5; no safety incidents.

---

## 18. ML metrics

| Area | Metric | Target |
|---|---|---|
| Summaries | Human acceptance rate | ≥ 70% |
| Summaries | Citation validity | ≥ 95% |
| Tagging | Macro F1 | ≥ 0.8 |
| Dedupe | Precision / recall | ≥ 0.9 / ≥ 0.8 |
| Search | nDCG@10 | ≥ 0.75 |
| Search | Zero-result rate | < 10% |
| RAG | Faithfulness | ≥ 0.9 |
| RAG | Citation accuracy | ≥ 95% |
| Recommendations | CTR uplift vs editorial baseline | ≥ 10% |
| Mock interview | Rubric adherence | ≥ 0.8 |
| Mock interview | User satisfaction | ≥ 4/5 |
| Cost | AI cost per active user | < $0.02 |
| Reliability | AI job success rate | ≥ 99% |

---

## 19. What not to build yet

- A general-purpose chatbot over the open web.
- Fully autonomous content publishing.
- Fine-tuning a custom model.
- Real-time collaborative editing.
- Voice interviews.
- A recommendation system that requires massive behavioural data.
- Multi-agent orchestration for its own sake.

Start with embeddings + search + reviewed summaries. Those deliver most of the value at a fraction of the risk.
