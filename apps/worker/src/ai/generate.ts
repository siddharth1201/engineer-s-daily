import type { Env } from "../types";

export interface GeneratedText {
  text: string;
  provider: string;
}

/**
 * Workers AI text models have shipped several response shapes over time
 * (`{ response: "..." }`, `{ response: { content: "..." } }`, OpenAI-style
 * `choices`, or an array of content blocks). Normalise them to plain text.
 */
export function extractAiText(raw: unknown): string | null {
  const seen = new Set<unknown>();

  function walk(value: unknown, depth: number): string | null {
    if (typeof value === "string") return value.trim().length > 0 ? value : null;
    if (depth > 5 || value === null || typeof value !== "object") return null;
    if (seen.has(value)) return null;
    seen.add(value);

    if (Array.isArray(value)) {
      for (const item of value) {
        const found = walk(item, depth + 1);
        if (found) return found;
      }
      return null;
    }

    const record = value as Record<string, unknown>;
    for (const key of [
      "response",
      "content",
      "text",
      "output_text",
      "choices",
      "result",
      "output",
      "message",
    ]) {
      if (!(key in record)) continue;
      const found = walk(record[key], depth + 1);
      if (found) return found;
    }
    return null;
  }

  return walk(raw, 0);
}

/** Small shared text generator for curriculum content.
 *  It reuses the same provider order as article editorial generation and
 *  returns null when no provider is configured, so callers can fall back to
 *  deterministic content. */
export async function generateText(
  env: Env,
  system: string,
  user: string,
  maxTokens = 500,
): Promise<GeneratedText | null> {
  const preference = env.EDITORIAL_PROVIDER;

  const workersAi = async (): Promise<GeneratedText | null> => {
    if (!env.AI) return null;
    const model = env.EDITORIAL_MODEL ?? "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
    const response = await env.AI.run(model, {
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      max_tokens: maxTokens,
      temperature: 0.3,
    });
    const text = extractAiText(response);
    return text ? { text, provider: "workers-ai" } : null;
  };

  const anthropic = async (): Promise<GeneratedText | null> => {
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
        max_tokens: maxTokens,
        temperature: 0.3,
        system,
        messages: [{ role: "user", content: user }],
      }),
      signal: AbortSignal.timeout(25_000),
    });
    if (!response.ok) throw new Error(`Anthropic ${response.status}`);
    const data = (await response.json()) as { content?: { type: string; text?: string }[] };
    const text = data.content?.find((part) => part.type === "text")?.text;
    return text ? { text, provider: "anthropic" } : null;
  };

  const openAi = async (): Promise<GeneratedText | null> => {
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
        max_tokens: maxTokens,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
      signal: AbortSignal.timeout(25_000),
    });
    if (!response.ok) throw new Error(`OpenAI ${response.status}`);
    const data = (await response.json()) as { choices?: { message?: { content?: string } }[] };
    const text = data.choices?.[0]?.message?.content;
    return text ? { text, provider: "openai" } : null;
  };

  const providers: (() => Promise<GeneratedText | null>)[] = [];
  if (preference === "anthropic") providers.push(anthropic);
  else if (preference === "openai") providers.push(openAi);
  else if (preference === "workers-ai") providers.push(workersAi);
  else if (preference !== "heuristic") providers.push(workersAi, anthropic, openAi);

  for (const call of providers) {
    try {
      const result = await call();
      if (result) return result;
    } catch (error) {
      console.warn("Curriculum generator provider failed", error);
    }
  }
  return null;
}

/** Extract a JSON object from a model response, tolerating code fences. */
export function extractJson(text: string): Record<string, unknown> | null {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
