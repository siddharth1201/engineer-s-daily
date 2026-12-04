import { XMLParser } from "fast-xml-parser";
import type { RawItem, SourceRecord } from "../types";
import { canonicalizeUrl } from "../lib/hash";

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  textNodeName: "#text",
  parseTagValue: false,
  removeNSPrefix: true,
  trimValues: true,
  htmlEntities: true,
  // Feeds routinely contain hundreds of HTML entities in summaries. The
  // parser's conservative defaults (1000 expansions / 100 KB) reject otherwise
  // valid feeds, so raise the ceilings while still bounding the work.
  processEntities: {
    enabled: true,
    maxTotalExpansions: 200_000,
    maxExpandedLength: 5_000_000,
    maxEntitySize: 20_000,
  },
});

type XmlRecord = Record<string, unknown>;

function text(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  if (value && typeof value === "object") {
    const record = value as XmlRecord;
    if ("#text" in record) return text(record["#text"]);
    if ("@_href" in record) return text(record["@_href"]);
  }
  return "";
}

const NAMED_ENTITIES: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  mdash: "—",
  ndash: "–",
  hellip: "…",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  copy: "©",
  reg: "®",
  trade: "™",
  times: "×",
  middot: "·",
  bull: "•",
  deg: "°",
};

function codePoint(value: number): string {
  try {
    return String.fromCodePoint(value);
  } catch {
    return "";
  }
}

function decodeEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => codePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => codePoint(Number.parseInt(dec, 10)))
    .replace(/&([a-z]+);/gi, (match, name: string) => NAMED_ENTITIES[name.toLowerCase()] ?? match);
}

function stripHtml(value: string): string {
  return decodeEntities(
    value
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim(),
  ).trim();
}

function matchesUrlPattern(source: SourceRecord, url: string): boolean {
  if (!source.url_pattern) return true;
  try {
    return new RegExp(source.url_pattern, "i").test(url);
  } catch {
    return true;
  }
}

function resolveUrl(raw: string, base: string): string {
  if (!raw) return "";
  try {
    return new URL(raw, base).toString();
  } catch {
    return "";
  }
}

function extractLink(entry: XmlRecord, base: string): string {
  const candidates = [entry.link, entry.url, entry.guid, entry.id, entry["@_href"]];
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (typeof candidate === "string") {
      const resolved = resolveUrl(candidate, base);
      if (resolved) return resolved;
      continue;
    }
    if (Array.isArray(candidate)) {
      for (const item of candidate) {
        const record = item as XmlRecord;
        const rel = text(record["@_rel"]);
        const href = text(record["@_href"]) || text(record["#text"]);
        if (href && (!rel || rel === "alternate")) {
          const resolved = resolveUrl(href, base);
          if (resolved) return resolved;
        }
      }
      continue;
    }
    if (typeof candidate === "object") {
      const record = candidate as XmlRecord;
      const href = text(record["@_href"]) || text(record["#text"]);
      const resolved = resolveUrl(href, base);
      if (resolved) return resolved;
    }
  }
  return "";
}

function extractAuthor(entry: XmlRecord, fallback: string): string {
  const candidates = [entry.author, entry.creator, entry["dc:creator"], entry["@_author"]];
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (typeof candidate === "string") return candidate;
    if (Array.isArray(candidate)) {
      const names = candidate.map((item) => text(item)).filter(Boolean);
      if (names.length) return names.join(", ");
    }
    if (typeof candidate === "object") {
      const record = candidate as XmlRecord;
      const name = text(record.name) || text(record["#text"]);
      if (name) return name;
    }
  }
  return fallback;
}

function cleanSummary(value: string): string {
  return value
    // Hacker News RSS appends machine-readable metadata to the description.
    .replace(/Article URL:\s*\S+\s*Comments URL:\s*\S+\s*Points:\s*\d+\s*#?\s*Comments:\s*\d+/gi, " ")
    // WordPress and many CMS feeds append a footer to every excerpt.
    .replace(/The post .*? appeared first on .*?\.?\s*$/i, " ")
    // EU and government feeds include an author/date line inside the body.
    .replace(/Anonymous \(not verified\)/gi, " ")
    .replace(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2}\/\d{2}\/\d{4} - \d{2}:\d{2}\b/g, " ")
    .replace(/\bDiscussion\s*\|\s*Link\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function hnPoints(summary: string): number | null {
  const match = /Points:\s*(\d+)/i.exec(summary);
  return match ? Number.parseInt(match[1] ?? "", 10) : null;
}

function trimToSentence(value: string, max: number): string {
  if (value.length <= max) return value;
  const slice = value.slice(0, max);
  const boundary = Math.max(
    slice.lastIndexOf(". "),
    slice.lastIndexOf("! "),
    slice.lastIndexOf("? "),
  );
  return boundary > max * 0.5 ? slice.slice(0, boundary + 1) : slice.trimEnd();
}

function extractSummary(entry: XmlRecord): string {
  // Prefer the short summary fields. Many feeds put the full article, including
  // bylines and captions, in content:encoded; that makes a poor edition summary.
  const candidates = [
    entry.summary,
    entry.description,
    entry.subtitle,
    entry["content:encoded"],
    entry.encoded,
    entry.content,
  ];
  for (const candidate of candidates) {
    const value = text(candidate);
    if (value) return trimToSentence(cleanSummary(stripHtml(value)), 900);
  }
  return "";
}

function extractImage(entry: XmlRecord, base: string): string | undefined {
  const candidates = [
    entry.thumbnail,
    entry.image,
    entry["media:thumbnail"],
    entry["media:content"],
    entry.enclosure,
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (typeof candidate === "string") {
      const resolved = resolveUrl(candidate, base);
      if (resolved) return resolved;
      continue;
    }
    if (Array.isArray(candidate)) {
      for (const item of candidate) {
        const record = item as XmlRecord;
        const url = text(record["@_url"]) || text(record.url);
        if (url) return resolveUrl(url, base);
      }
      continue;
    }
    if (typeof candidate === "object") {
      const record = candidate as XmlRecord;
      const url = text(record["@_url"]) || text(record.url);
      if (url) return resolveUrl(url, base);
    }
  }
  return undefined;
}

function extractDate(entry: XmlRecord): string {
  const candidates = [
    entry.published,
    entry.updated,
    entry.pubDate,
    entry.date,
    entry["dc:date"],
    entry.lastmod,
  ];
  for (const candidate of candidates) {
    const value = text(candidate);
    if (!value) continue;
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }
  return new Date().toISOString();
}

function entriesFromXml(parsed: XmlRecord): XmlRecord[] {
  const rss = parsed.rss as XmlRecord | undefined;
  const channel = rss?.channel as XmlRecord | undefined;
  if (channel) {
    const items = channel.item;
    if (Array.isArray(items)) return items as XmlRecord[];
    if (items) return [items as XmlRecord];
  }

  const feed = parsed.feed as XmlRecord | undefined;
  if (feed) {
    const entries = feed.entry;
    if (Array.isArray(entries)) return entries as XmlRecord[];
    if (entries) return [entries as XmlRecord];
  }

  const rdf = parsed.RDF as XmlRecord | undefined;
  if (rdf) {
    const items = rdf.item;
    if (Array.isArray(items)) return items as XmlRecord[];
    if (items) return [items as XmlRecord];
  }

  return [];
}

function normalizeItem(entry: XmlRecord, source: SourceRecord, base: string): RawItem | null {
  const title = stripHtml(text(entry.title) || text(entry.name)).slice(0, 300);
  const url = canonicalizeUrl(extractLink(entry, base));
  if (!title || title.length < 8 || !url) return null;

  if (source.adapter === "hn") {
    const raw = text(entry.description) || text(entry.summary);
    const points = hnPoints(raw);
    // A one-point submission is not signal, it is the firehose.
    if (points !== null && points < 25) return null;
  }

  return {
    title,
    url,
    author: extractAuthor(entry, source.name),
    publishedAt: extractDate(entry),
    summary: extractSummary(entry),
    imageUrl: extractImage(entry, base),
    guid: text(entry.guid) || text(entry.id) || undefined,
  };
}

function parseXmlFeed(source: SourceRecord, body: string): RawItem[] {
  const parsed = xmlParser.parse(body) as XmlRecord;
  const base = source.feed_url ?? source.homepage;
  const items = entriesFromXml(parsed).map(
    (entry): RawItem | null => normalizeItem(entry, source, base),
  );
  return items.filter((item): item is RawItem => item !== null);
}

function parseJsonFeed(source: SourceRecord, body: string): RawItem[] {
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    return [];
  }
  const record = data as Record<string, unknown>;
  const items = Array.isArray(record.items)
    ? (record.items as Record<string, unknown>[])
    : Array.isArray(data)
      ? (data as Record<string, unknown>[])
      : [];

  return items
    .map((item): RawItem | null => {
      const title = stripHtml(String(item.title ?? item.name ?? "")).slice(0, 300);
      const rawUrl = String(item.url ?? item.link ?? item.external_url ?? "");
      const url = canonicalizeUrl(resolveUrl(rawUrl, source.homepage));
      if (!title || title.length < 8 || !url) return null;
      const summary = cleanSummary(
        stripHtml(String(item.summary ?? item.content_text ?? item.description ?? "")),
      ).slice(0, 1200);
      const published = String(
        item.date_published ?? item.published ?? item.date_modified ?? new Date().toISOString(),
      );
      return {
        title,
        url,
        author: String(item.author ?? source.name),
        publishedAt: new Date(published).toISOString(),
        summary,
        imageUrl: item.image ? resolveUrl(String(item.image), source.homepage) : undefined,
        guid: item.id ? String(item.id) : undefined,
      } satisfies RawItem;
    })
    .filter((item): item is RawItem => item !== null);
}

function parseSitemap(source: SourceRecord, body: string): RawItem[] {
  const parsed = xmlParser.parse(body) as XmlRecord;
  const urlset = parsed.urlset as XmlRecord | undefined;
  const urls = urlset?.url;
  const entries = Array.isArray(urls) ? (urls as XmlRecord[]) : urls ? [urls as XmlRecord] : [];

  return entries
    .map((entry): RawItem | null => {
      const loc = text(entry.loc);
      if (!loc) return null;
      // Match the pattern against the URL the site publishes: canonicalization
      // strips "www." and trailing slashes, which would defeat most patterns.
      if (!matchesUrlPattern(source, loc)) return null;
      const url = canonicalizeUrl(loc);
      const slug = decodeURIComponent(url.split("/").filter(Boolean).pop() ?? "");
      const title = slug.replace(/[-_]+/g, " ").replace(/\.(html?|php|aspx)$/i, "").trim();
      if (title.length < 8) return null;
      // Sitemaps often expose opaque IDs (news250528) rather than headlines.
      // Those are not stories and should never reach the feed.
      if (/^(news|post|article|blog|page|item)?[-_ ]?\d{4,}$/i.test(title)) return null;
      if (!/[a-z]{4,}/i.test(title)) return null;
      return {
        title,
        url,
        author: source.name,
        publishedAt: extractDate(entry),
        summary: "",
      } satisfies RawItem;
    })
    .filter((item): item is RawItem => item !== null);
}

/** Trim card chrome (category, date, byline) from an anchor's text. */
function cleanAnchorTitle(value: string): string {
  return value
    // Leading publish date: "Aug 18, 2026 ·", "2026.11.30", "18 Aug 2026".
    .replace(/^[A-Z][a-z]{2}\s+\d{1,2},\s+\d{4}\s*[·•|–—-]?\s*/i, "")
    .replace(/^\d{4}[./-]\d{1,2}[./-]\d{1,2}\s*[·•|–—-]?\s*/, "")
    .replace(/^\d{1,2}\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{4}\s*[·•|–—-]?\s*/i, "")
    // Trailing read time and category chrome.
    .replace(/\s+\d+\s*min(?:ute)?s?\s+read\b[\s\S]*$/i, "")
    .replace(/\s+·\s+.*$/, "")
    .replace(/\s+\d{1,2}:\d{2}(?::\d{2})?\s*$/, "")
    .replace(/\s+(Our|We['’]re|Read more|Learn more|Discover|See how|Watch|Listen)\b[\s\S]*$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Collect the text of every element matching a tag pattern, in order. */
function collectTexts(html: string, tagPattern: string): string[] {
  const re = new RegExp(`<${tagPattern}\\b[^>]*>([\\s\\S]*?)<\\/${tagPattern}>`, "gi");
  const values: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(html)) !== null) {
    const value = stripHtml(match[1] ?? "");
    if (value) values.push(value);
  }
  return values;
}

/** Navigation and category cards are not stories. */
const GENERIC_CARD_TITLE =
  /^(announcements?|news|blog|research|engineering|company|product|architecture|culture|design|product updates?|all posts?|view all|learn more|read more|see all|more|partnerships?|company \+ culture|people stories)$/i;

function parseHtml(source: SourceRecord, body: string): RawItem[] {
  const base = source.homepage;
  const items: RawItem[] = [];
  const anchor = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = anchor.exec(body)) !== null) {
    const href = match[1] ?? "";
    const inner = match[2] ?? "";
    const rawUrl = resolveUrl(href, base);
    if (!rawUrl || !rawUrl.startsWith("http")) continue;
    // Match the pattern against the URL the site publishes: canonicalization
    // strips "www." and trailing slashes, which would defeat most patterns.
    if (!matchesUrlPattern(source, rawUrl)) continue;
    const url = canonicalizeUrl(rawUrl);

    // Sites disagree about where the headline lives: Anthropic and vLLM use a
    // heading, Cursor and Cockroach a paragraph, IBM and Notion a span. Try the
    // structured elements first, then fall back to the cleaned anchor text.
    const headings = collectTexts(inner, "h[1-4]");
    const paragraphs = collectTexts(inner, "p");
    const spans = collectTexts(inner, "span");

    let title = "";
    let summary = "";
    if (headings.length > 0) {
      // Cards often stack a category heading ("Engineering") above the real
      // headline, so take the longest heading rather than the first.
      title = headings.reduce((longest, value) => (value.length > longest.length ? value : longest), "");
      summary = paragraphs.find((value) => value.length >= 40) ?? "";
    } else {
      const paragraphTitle = paragraphs.find((value) => value.length >= 12 && value.length <= 200);
      if (paragraphTitle) {
        title = paragraphTitle;
        summary = paragraphs.filter((value) => value !== paragraphTitle).join(" ");
      } else {
        const spanTitle = spans.find((value) => value.length >= 12 && value.length <= 200);
        if (spanTitle) {
          title = spanTitle;
          summary = spans.filter((value) => value !== spanTitle && value.length >= 40).join(" ");
        } else if (spans.length > 0) {
          summary = spans.join(" ");
        }
      }
    }

    title = cleanAnchorTitle(title || stripHtml(inner));
    summary = cleanSummary(summary);

    // Notion and similar sites split the headline and excerpt across two
    // anchors for the same URL; keep whichever summary is richer.
    const existing = items.find((item) => item.url === url);
    if (existing) {
      if (summary.length > (existing.summary?.length ?? 0)) existing.summary = summary.slice(0, 700);
      continue;
    }

    if (title.length < 12 || title.length > 200) continue;
    if (GENERIC_CARD_TITLE.test(title)) continue;

    items.push({
      title: title.slice(0, 300),
      url,
      author: source.name,
      publishedAt: new Date().toISOString(),
      summary: summary.slice(0, 700),
    });
    if (items.length >= 30) break;
  }
  return items;
}

export function parseBody(source: SourceRecord, body: string): RawItem[] {
  switch (source.adapter) {
    case "json":
      return parseJsonFeed(source, body);
    case "sitemap":
      return parseSitemap(source, body);
    case "html":
      return parseHtml(source, body);
    case "rss":
    case "atom":
    case "github":
    case "arxiv":
    case "huggingface":
    case "hn":
      return parseXmlFeed(source, body);
    case "manual":
      return [];
    default:
      return [];
  }
}
