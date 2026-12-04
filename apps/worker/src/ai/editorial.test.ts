import { describe, expect, it } from "vitest";
import type { ArticleRow, Env } from "../types";
import { generateEditorial, heuristicEditorial } from "./editorial";

function article(overrides: Partial<ArticleRow> = {}): ArticleRow {
  return {
    id: "a1",
    canonical_url: "https://example.com/post",
    url_hash: "hash",
    title: "A new inference engine cuts serving latency",
    author: null,
    source_id: "source",
    source_name: "Example Engineering",
    published_at: new Date().toISOString(),
    fetched_at: new Date().toISOString(),
    summary:
      "The engine batches requests more aggressively and caches KV state across turns. Early benchmarks show lower tail latency.",
    content_hash: null,
    language: "en",
    word_count: 30,
    read_time_minutes: 1,
    image_url: null,
    category: "ai",
    domains_json: '["infrastructure"]',
    content_types_json: "[]",
    modalities_json: "[]",
    impact: "notable",
    lifecycle: null,
    audience_json: "[]",
    entities_json: "[]",
    cluster_id: null,
    impact_score: 0.8,
    why_it_matters: null,
    key_takeaways_json: "[]",
    embedding_id: null,
    status: "new",
    review_status: "none",
    ai_job_id: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

const env = { ENVIRONMENT: "test" } as unknown as Env;

describe("heuristicEditorial", () => {
  it("uses the primary domain and the summary for a grounded draft", () => {
    const draft = heuristicEditorial(article());
    expect(draft.whyItMatters).toMatch(/infrastructure|cost|latency/i);
    expect(draft.whyItMatters).toContain("batches requests");
    expect(draft.keyTakeaways.length).toBeGreaterThan(0);
  });

  it("is explicit when the summary is missing", () => {
    const draft = heuristicEditorial(article({ summary: "" }));
    expect(draft.whyItMatters.length).toBeGreaterThan(20);
    expect(draft.keyTakeaways.length).toBeGreaterThan(0);
  });
});

describe("generateEditorial", () => {
  it("falls back to the rule-based provider when no model is configured", async () => {
    const result = await generateEditorial(env, article());
    expect(result.provider).toBe("heuristic");
    expect(result.model).toBe("rules-v1");
    expect(result.whyItMatters.length).toBeGreaterThan(20);
  });
});
