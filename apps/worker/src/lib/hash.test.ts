import { describe, expect, it } from "vitest";
import { canonicalizeUrl, jaccardSimilarity, sha256Hex, titlesAreSimilar, trigrams } from "./hash";

describe("canonicalizeUrl", () => {
  it("strips tracking parameters", () => {
    expect(
      canonicalizeUrl("https://Example.com/post/?utm_source=x&utm_medium=y&id=7"),
    ).toBe("https://example.com/post?id=7");
  });

  it("removes trailing slashes and fragments", () => {
    expect(canonicalizeUrl("https://example.com/post/#section")).toBe(
      "https://example.com/post",
    );
  });

  it("keeps the root path", () => {
    expect(canonicalizeUrl("https://example.com/")).toBe("https://example.com/");
  });
});

describe("title similarity", () => {
  it("detects near-duplicate headlines", () => {
    expect(
      titlesAreSimilar(
        "OpenAI launches GPT-5 with improved reasoning",
        "OpenAI launches GPT-5 with better reasoning",
      ),
    ).toBe(true);
  });

  it("keeps unrelated headlines apart", () => {
    expect(
      titlesAreSimilar(
        "OpenAI launches GPT-5 with improved reasoning",
        "Postgres 18 ships asynchronous I/O",
      ),
    ).toBe(false);
  });

  it("computes a bounded Jaccard score", () => {
    const score = jaccardSimilarity(trigrams("distributed systems"), trigrams("distributed systems"));
    expect(score).toBe(1);
  });
});

describe("sha256Hex", () => {
  it("is deterministic", async () => {
    const first = await sha256Hex("https://example.com/post");
    const second = await sha256Hex("https://example.com/post");
    expect(first).toBe(second);
    expect(first).toHaveLength(64);
  });
});
