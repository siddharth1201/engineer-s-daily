import { describe, expect, it } from "vitest";
import type { SourceRecord } from "../types";
import { parseBody } from "./adapters";

const source: SourceRecord = {
  id: "example",
  name: "Example",
  homepage: "https://example.com",
  feed_url: "https://example.com/rss.xml",
  url_pattern: null,
  adapter: "rss",
  tier: 1,
  category: "ai",
  domains_json: '["models"]',
  official: 1,
  active: 1,
  reputation: 0.9,
  fetch_interval_minutes: 30,
  company_slug: null,
  region: "global",
  headers_json: null,
  etag: null,
  last_modified: null,
  last_fetched_at: null,
  last_success_at: null,
  last_error: null,
  error_count: 0,
};

const rss = `<?xml version="1.0"?>
<rss version="2.0">
  <channel>
    <title>Example</title>
    <item>
      <title>OpenAI launches a new reasoning model</title>
      <link>https://example.com/posts/gpt?utm_source=rss</link>
      <pubDate>Tue, 02 Dec 2026 08:00:00 GMT</pubDate>
      <description><![CDATA[<p>A <strong>new</strong> model with better reasoning.</p>]]></description>
    </item>
    <item>
      <title>Tiny</title>
      <link>https://example.com/posts/short</link>
    </item>
  </channel>
</rss>`;

describe("parseBody (RSS)", () => {
  it("extracts items, strips HTML, and canonicalises URLs", () => {
    const items = parseBody(source, rss);
    expect(items).toHaveLength(1);
    expect(items[0]?.title).toBe("OpenAI launches a new reasoning model");
    expect(items[0]?.url).toBe("https://example.com/posts/gpt");
    expect(items[0]?.summary).toBe("A new model with better reasoning.");
  });

  it("returns no items for a manual adapter", () => {
    expect(parseBody({ ...source, adapter: "manual" }, rss)).toEqual([]);
  });

  it("parses a JSON Feed", () => {
    const json = JSON.stringify({
      version: "https://jsonfeed.org/version/1.1",
      items: [
        {
          id: "1",
          title: "A JSON feed item about agents",
          url: "https://example.com/json-item",
          date_published: "2026-12-02T08:00:00Z",
          content_text: "Plain text summary.",
        },
      ],
    });
    const items = parseBody({ ...source, adapter: "json" }, json);
    expect(items).toHaveLength(1);
    expect(items[0]?.url).toBe("https://example.com/json-item");
  });

  it("decodes numeric and named HTML entities in titles", () => {
    const encoded = `<?xml version="1.0"?>
<rss version="2.0"><channel><title>Example</title><item>
  <title>There&#8217;s a lot of open-source data &amp; tooling</title>
  <link>https://example.com/posts/entities</link>
  <description><![CDATA[<p>R&amp;D &#x2014; not &#34;magic&#34;.</p>]]></description>
</item></channel></rss>`;
    const items = parseBody(source, encoded);
    expect(items).toHaveLength(1);
    expect(items[0]?.title).toBe("There’s a lot of open-source data & tooling");
    expect(items[0]?.summary).toBe('R&D — not "magic".');
  });
});
