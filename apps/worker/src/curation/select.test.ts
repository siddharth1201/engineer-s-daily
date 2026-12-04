import { describe, expect, it } from "vitest";
import { pickPrimaryDomain, selectForEdition, type Candidate } from "./select";

function article(overrides: Partial<Candidate>): Candidate {
  const base: Candidate = {
    id: overrides.id ?? crypto.randomUUID(),
    canonical_url: "https://example.com/post",
    url_hash: "hash",
    title: "Example article",
    author: null,
    source_id: "source",
    source_name: "Source",
    published_at: new Date().toISOString(),
    fetched_at: new Date().toISOString(),
    summary: "Summary",
    content_hash: null,
    language: "en",
    word_count: 100,
    read_time_minutes: 1,
    image_url: null,
    category: "ai",
    domains_json: '["models"]',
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
    review_status: "pending",
    ai_job_id: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    reputation: 0.9,
    tier: 1,
    official: 1,
  };
  return { ...base, ...overrides };
}

describe("pickPrimaryDomain", () => {
  it("prefers the highest-signal domain", () => {
    expect(pickPrimaryDomain(["content", "models"])).toBe("models");
  });
});

describe("selectForEdition", () => {
  it("caps the AI lead section and engineering section", () => {
    const candidates: Candidate[] = [];
    for (let i = 0; i < 20; i++) {
      candidates.push(
        article({
          id: `ai-${i}`,
          title: `AI story number ${i} about model release`,
          source_id: `source-${i}`,
          domains_json: JSON.stringify([i % 2 === 0 ? "models" : "coding"]),
        }),
      );
    }
    for (let i = 0; i < 10; i++) {
      candidates.push(
        article({
          id: `eng-${i}`,
          title: `Engineering story number ${i} about databases`,
          category: "engineering",
          source_id: `eng-${i}`,
        }),
      );
    }

    const result = selectForEdition(candidates);
    expect(result.ai.length).toBeLessThanOrEqual(8);
    expect(result.engineering.length).toBeLessThanOrEqual(5);
    expect(result.ai.length).toBeGreaterThan(0);
    expect(result.engineering.length).toBeGreaterThan(0);
  });

  it("collapses near-duplicate stories into one item", () => {
    const candidates = [
      article({
        id: "a",
        title: "OpenAI launches GPT-5 with improved reasoning",
        source_id: "s1",
      }),
      article({
        id: "b",
        title: "OpenAI launches GPT-5 with better reasoning",
        source_id: "s2",
      }),
      article({
        id: "c",
        title: "A completely different story about database indexes",
        source_id: "s3",
        domains_json: '["infrastructure"]',
      }),
    ];

    const result = selectForEdition(candidates);
    expect(result.ai).toHaveLength(2);
  });

  it("never selects more than two items from one source", () => {
    const candidates = Array.from({ length: 8 }, (_, index) =>
      article({
        id: `same-${index}`,
        title: `Distinct headline ${index} about a model launch`,
        source_id: "same-source",
      }),
    );

    const result = selectForEdition(candidates);
    expect(result.ai.length).toBeLessThanOrEqual(2);
  });
});
