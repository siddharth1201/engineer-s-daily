import { describe, expect, it } from "vitest";
import { hasErrors, loadContent } from "./content";
import { SourceSchema } from "./schemas";

describe("content bundle", () => {
  const { bundle, issues } = loadContent();

  it("validates without errors", () => {
    expect(hasErrors(issues)).toBe(false);
  });

  it("has a global source registry", () => {
    expect(bundle.sources.length).toBeGreaterThan(40);
    expect(new Set(bundle.sources.map((source) => source.region)).size).toBeGreaterThan(5);
  });

  it("gives every AI source at least one domain and a feed URL", () => {
    for (const source of bundle.sources.filter((item) => item.category === "ai")) {
      expect(source.domains.length).toBeGreaterThan(0);
      expect(source.feedUrl).toBeTruthy();
    }
  });

  it("keeps source ids unique", () => {
    const ids = bundle.sources.map((source) => source.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("has lessons with objectives and a valid path", () => {
    const pathIds = new Set(bundle.paths.map((path) => path.id));
    for (const lesson of bundle.lessons) {
      expect(lesson.objectives.length).toBeGreaterThan(0);
      expect(lesson.body.length).toBeGreaterThan(200);
      expect(pathIds.has(lesson.pathId)).toBe(true);
    }
  });

  it("orders every path item and references a real lesson", () => {
    const lessonIds = new Set(bundle.lessons.map((lesson) => lesson.id));
    for (const path of bundle.paths) {
      const positions = path.items.map((item) => item.position);
      expect(positions).toEqual([...positions].sort((a, b) => a - b));
      for (const item of path.items) expect(lessonIds.has(item.lessonId)).toBe(true);
    }
  });
});

describe("source schema", () => {
  it("rejects an AI source without a domain", () => {
    const result = SourceSchema.safeParse({
      id: "example",
      name: "Example",
      homepage: "https://example.com",
      feedUrl: "https://example.com/rss.xml",
      adapter: "rss",
      category: "ai",
      domains: [],
    });
    expect(result.success).toBe(false);
  });

  it("rejects a non-manual source without a feed URL", () => {
    const result = SourceSchema.safeParse({
      id: "example",
      name: "Example",
      homepage: "https://example.com",
      adapter: "rss",
      category: "engineering",
    });
    expect(result.success).toBe(false);
  });
});
