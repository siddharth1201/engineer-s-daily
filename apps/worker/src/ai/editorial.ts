import type { AiDomain, ArticleRow, Env } from "../types";
import { extractAiText } from "./generate";

export interface EditorialDraft {
  whyItMatters: string;
  keyTakeaways: string[];
}

export interface EditorialResult extends EditorialDraft {
  provider: string;
  model: string;
  latencyMs: number;
}

const SYSTEM_PROMPT = `You are the editor of Engineer Daily, a publication for working software engineers.
Write one tight "why it matters" paragraph (2-3 sentences, max 60 words) and 2-3 short takeaways for the story.
Rules:
- Explain the consequence for engineers: what changes, what to watch, what trade-off it exposes.
- Do not repeat the headline. Do not use hype ("revolutionary", "game-changing").
- Do not invent facts that are not in the provided title/summary. If the summary is thin, be explicit about what is unknown.
- Return ONLY valid JSON with this shape: {"whyItMatters": string, "keyTakeaways": string[]}`;

const DOMAIN_CONSEQUENCE: Record<AiDomain, string> = {
  models:
    "A new model or capability moves the baseline that builders and competitors have to match; the useful question is what it makes cheaper or more reliable.",
  products:
    "A shipped product is the concrete test of a capability: what it replaces, what it costs, and whether teams adopt it without being told to.",
  research:
    "Research like this usually reaches products through benchmarks and methods rather than headlines, so the mechanism is the part worth tracking.",
  coding:
    "Developer tooling compounds: a change here alters how teams write, review, and ship code long after the announcement fades.",
  content:
    "Generation quality changes production workflows, not just demos; the constraint to watch is review cost and provenance.",
  agents:
    "Agent progress changes what can be automated end to end, which shifts the boundary between tooling and headcount.",
  infrastructure:
    "Infrastructure changes propagate through cost, latency, and reliability, so the downstream effects matter more than the launch itself.",
  enterprise:
    "Enterprise adoption is where capabilities become default workflows and durable revenue, which is a slower but stronger signal than a demo.",
  consumer:
    "Consumer launches are a leading indicator of what mainstream users will expect from every product within a year.",
  safety:
    "Safety and reliability signals set the constraints on what can ship and how fast, especially for teams operating in regulated markets.",
  policy:
    "Policy decisions change the legal and operational envelope for everyone building in this space, including teams outside the named jurisdiction.",
  "open-source":
    "Open weights and open source set the floor for what everyone can build without permission, which changes competitive dynamics quickly.",
};

function primaryDomain(article: ArticleRow): AiDomain {
  if (article.category === "engineering") return "infrastructure";
  const text = `${article.title} ${article.summary}`;
  // Prefer the domain the story is actually about over the source's default
  // "models" tag.
  if (/\b(regulat|policy|law|compliance|government|act\b|court)\b/i.test(text)) return "policy";
  if (/\b(safety|alignment|misuse|harm|jailbreak|red team|incident|breach)\b/i.test(text)) {
    return "safety";
  }
  if (/\b(paper|arxiv|study|research|benchmark|evaluation|dataset|ablation)\b/i.test(text)) {
    return "research";
  }
  try {
    const parsed = JSON.parse(article.domains_json) as AiDomain[];
    return parsed[0] ?? "models";
  } catch {
    return "models";
  }
}

function sentences(value: string): string[] {
  return value
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 20);
}

/** Remove author blocks and CMS chrome that leaks into feed summaries. */
function cleanContext(value: string): string {
  return value
    .replace(/^Author:\s*.*?(?=\b(Introduction|At |In |The |This ))/i, " ")
    .replace(/\bIntroduction\b/gi, " ")
    .replace(/Anonymous \(not verified\)/gi, " ")
    .replace(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2}\/\d{2}\/\d{4} - \d{2}:\d{2}\b/g, " ")
    .replace(/\bThe post .*? appeared first on .*?\.?\s*$/i, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Clip at a sentence or word boundary so the heuristic never ends mid-word. */
function clip(value: string, max: number): string {
  if (value.length <= max) return value;
  const slice = value.slice(0, max);
  const sentenceEnd = Math.max(
    slice.lastIndexOf(". "),
    slice.lastIndexOf("! "),
    slice.lastIndexOf("? "),
  );
  if (sentenceEnd > max * 0.5) return slice.slice(0, sentenceEnd + 1).trim();
  const wordEnd = slice.lastIndexOf(" ");
  return `${slice.slice(0, wordEnd > 0 ? wordEnd : max).trim()}…`;
}

function consequenceFor(article: ArticleRow, domain: AiDomain): string {
  const text = `${article.title} ${article.summary}`;
  if (/\b(cost|pricing|price|spend|budget|roi)\b/i.test(text)) {
    return "The practical question is how it changes unit cost and the budget teams have to plan around.";
  }
  if (/\b(vulnerab|security|breach|exploit|patch|cve)\b/i.test(text)) {
    return "The threat model and the patch burden change, so security teams should treat it as an operational input, not a headline.";
  }
  if (/\b(latency|throughput|capacity|scal(e|ing)|migration)\b/i.test(text)) {
    return "Latency, capacity, and rollback risk are the constraints that decide whether this is usable in production.";
  }
  if (/\b(regulation|regulat|ban|law|compliance|court|act\b)\b/i.test(text)) {
    return "Compliance scope expands, and teams outside the named jurisdiction can still inherit the requirement.";
  }
  if (/\b(open[- ]source|open[- ]weight|weights?)\b/i.test(text)) {
    return "What teams can build without permission changes, which is a competitive signal beyond the benchmark.";
  }
  return DOMAIN_CONSEQUENCE[domain];
}

/**
 * Deterministic fallback used when no model provider is configured or the
 * provider fails. It is rule-based, not generated, and still lands in the human
 * review queue before it can appear in a published edition.
 */
export function heuristicEditorial(article: ArticleRow): EditorialDraft {
  const domain = primaryDomain(article);
  const cleaned = cleanContext(article.summary);
  // Many feeds repeat the headline at the start of the description; drop it so
  // the "why it matters" does not open by restating the story.
  const title = article.title.trim();
  const body =
    title && cleaned.toLowerCase().startsWith(title.toLowerCase())
      ? cleaned.slice(title.length).replace(/^[\s:–—-]+/, "")
      : cleaned;
  const summarySentences = sentences(body);
  const context = clip(summarySentences[0] ?? "", 200);
  const consequence = consequenceFor(article, domain);
  const why = context
    ? `${context} ${consequence}`
    : `${consequence} The source does not provide enough detail yet to judge the specific trade-off.`;

  const takeaways = summarySentences.slice(1, 4);
  if (takeaways.length === 0) {
    takeaways.push(`Domain: ${domain}`, `Source: ${article.source_name ?? article.source_id}`);
  }

  return {
    whyItMatters: why.slice(0, 480),
    keyTakeaways: takeaways.map((item) => clip(item, 220)),
  };
}

interface ProviderOutput {
  provider: string;
  model: string;
  text: string;
}

function userPrompt(article: ArticleRow): string {
  return JSON.stringify({
    title: article.title,
    source: article.source_name ?? article.source_id,
    category: article.category,
    domains: article.domains_json,
    impact: article.impact,
    summary: article.summary,
  });
}

function parseDraft(text: string): EditorialDraft | null {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;

  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1)) as {
      whyItMatters?: unknown;
      keyTakeaways?: unknown;
    };
    const why = typeof parsed.whyItMatters === "string" ? parsed.whyItMatters.trim() : "";
    const takeaways = Array.isArray(parsed.keyTakeaways)
      ? parsed.keyTakeaways
          .filter((item): item is string => typeof item === "string")
          .map((item) => item.trim())
          .filter(Boolean)
          .slice(0, 3)
      : [];
    if (why.length < 20) return null;
    return {
      whyItMatters: why.slice(0, 500),
      keyTakeaways: takeaways.map((item) => item.slice(0, 240)),
    };
  } catch {
    return null;
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      setTimeout(() => reject(new Error(`Timed out after ${ms}ms`)), ms);
    }),
  ]);
}

async function callWorkersAi(env: Env, article: ArticleRow): Promise<ProviderOutput | null> {
  if (!env.AI) return null;
  const model = env.EDITORIAL_MODEL ?? "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
  const raw = await withTimeout(
    env.AI.run(model, {
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: userPrompt(article) },
      ],
      max_tokens: 400,
      temperature: 0.3,
    }),
    60_000,
  );
  const text = extractAiText(raw);
  if (!text) return null;
  return { provider: "workers-ai", model, text };
}

async function callAnthropic(env: Env, article: ArticleRow): Promise<ProviderOutput | null> {
  if (!env.ANTHROPIC_API_KEY) return null;
  const model = env.ANTHROPIC_MODEL ?? "claude-3-5-haiku-latest";
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: 400,
      temperature: 0.3,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: userPrompt(article) }],
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Anthropic ${response.status}`);
  const data = (await response.json()) as { content?: { type: string; text?: string }[] };
  const text = data.content?.find((part) => part.type === "text")?.text;
  if (!text) return null;
  return { provider: "anthropic", model, text };
}

async function callOpenAi(env: Env, article: ArticleRow): Promise<ProviderOutput | null> {
  if (!env.OPENAI_API_KEY) return null;
  const model = env.OPENAI_MODEL ?? "gpt-4o-mini";
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${env.OPENAI_API_KEY}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.3,
      max_tokens: 400,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: userPrompt(article) },
      ],
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`OpenAI ${response.status}`);
  const data = (await response.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  const text = data.choices?.[0]?.message?.content;
  if (!text) return null;
  return { provider: "openai", model, text };
}

/**
 * Generate an editorial draft for one article.
 *
 * Provider order is explicit via EDITORIAL_PROVIDER; otherwise Workers AI is
 * preferred (no external key), then Anthropic, then OpenAI. If every provider
 * is unavailable the deterministic heuristic keeps the workflow moving, and the
 * result is still marked pending human review.
 */
export async function generateEditorial(
  env: Env,
  article: ArticleRow,
): Promise<EditorialResult> {
  const started = Date.now();
  const preference = env.EDITORIAL_PROVIDER;

  const providers: (() => Promise<ProviderOutput | null>)[] = [];
  if (preference === "anthropic") providers.push(() => callAnthropic(env, article));
  if (preference === "openai") providers.push(() => callOpenAi(env, article));
  if (preference === "workers-ai") providers.push(() => callWorkersAi(env, article));
  if (!preference) {
    providers.push(
      () => callWorkersAi(env, article),
      () => callAnthropic(env, article),
      () => callOpenAi(env, article),
    );
  }

  for (const call of providers) {
    try {
      const output = await call();
      if (!output) continue;
      const draft = parseDraft(output.text);
      if (!draft) continue;
      return {
        ...draft,
        provider: output.provider,
        model: output.model,
        latencyMs: Date.now() - started,
      };
    } catch (error) {
      console.warn("Editorial provider failed", error);
    }
  }

  return {
    ...heuristicEditorial(article),
    provider: "heuristic",
    model: "rules-v1",
    latencyMs: Date.now() - started,
  };
}
