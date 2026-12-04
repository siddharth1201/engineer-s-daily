import type { AiDomain, Impact, RawItem, SourceRecord } from "../types";

const RELEASE_PATTERNS = /\b(launch|launches|launched|release|releases|released|introduc|announc|unveil|now available|generally available|ships?)\b/i;
const RESEARCH_PATTERNS = /\b(paper|arxiv|study|research|benchmark|evaluation|dataset|ablation|method)\b/i;
const POLICY_PATTERNS = /\b(regulat|policy|act\b|law\b|compliance|government|senate|congress|eu ai act|executive order|court)\b/i;
const SAFETY_PATTERNS = /\b(safety|alignment|misuse|risk|harm|jailbreak|red team|incident|breach)\b/i;
const FUNDING_PATTERNS = /\b(raises?|funding|series [a-e]|valuation|investment|acquires?|acquisition|ipo)\b/i;
const CODING_PATTERNS = /\b(code|coding|developer|ide\b|copilot|agent|sdk|api\b|compiler|debug)\b/i;
const CONTENT_PATTERNS = /\b(image|video|audio|voice|music|design|creative|render|diffusion|generation)\b/i;
const INFRA_PATTERNS = /\b(chip|gpu|tpu|cluster|data center|datacenter|inference|serving|latency|throughput|compute|silicon)\b/i;
const AGENT_PATTERNS = /\b(agent|tool use|mcp\b|workflow|automation|computer use|orchestrat)\b/i;
const ENTERPRISE_PATTERNS = /\b(enterprise|copilot|workspace|productivity|meeting|crm|erp|search)\b/i;
const CONSUMER_PATTERNS = /\b(chatbot|assistant|app\b|consumer|mobile|social|browser)\b/i;
const OPEN_SOURCE_PATTERNS = /\b(open[- ]source|open[- ]weight|github|apache|mit license|llama|weights)\b/i;

/**
 * General-interest feeds (VC blogs, broad tech press) are useful but noisy.
 * When an engineering source is not an official engineering blog, require a
 * concrete systems signal before the item can enter the edition.
 */
const ENGINEERING_SIGNAL =
  /\b(distributed|database|postgres|mysql|sqlite|redis|kafka|queue|stream(ing)?|storage|shard|partition|replicat|consensus|raft|paxos|latency|throughput|scalab|kubernetes|k8s|container|microservice|service mesh|observability|tracing|incident|outage|caching|cache|compiler|runtime|concurrency|consistency|architecture|infrastructure|backend|api design|sdk|deploy|migration|schema|index(es|ing)?|query planner|memory|garbage collect|network(ing)?|tcp|http\/[23]|dns|tls|cryptograph|security)\b/i;

export function isEngineeringRelevant(source: SourceRecord, item: RawItem): boolean {
  if (source.category !== "engineering") return true;
  if (source.official) return true;
  return ENGINEERING_SIGNAL.test(`${item.title} ${item.summary}`);
}

export function inferDomains(source: SourceRecord, item: RawItem): AiDomain[] {
  const text = `${item.title} ${item.summary}`;
  const domains = new Set<AiDomain>();

  try {
    for (const domain of JSON.parse(source.domains_json) as AiDomain[]) {
      domains.add(domain);
    }
  } catch {
    // Ignore malformed domain config.
  }

  if (RESEARCH_PATTERNS.test(text)) domains.add("research");
  if (POLICY_PATTERNS.test(text)) domains.add("policy");
  if (SAFETY_PATTERNS.test(text)) domains.add("safety");
  if (CODING_PATTERNS.test(text)) domains.add("coding");
  if (CONTENT_PATTERNS.test(text)) domains.add("content");
  if (INFRA_PATTERNS.test(text)) domains.add("infrastructure");
  if (AGENT_PATTERNS.test(text)) domains.add("agents");
  if (ENTERPRISE_PATTERNS.test(text)) domains.add("enterprise");
  if (CONSUMER_PATTERNS.test(text)) domains.add("consumer");
  if (OPEN_SOURCE_PATTERNS.test(text)) domains.add("open-source");
  if (RELEASE_PATTERNS.test(text)) {
    domains.add("products");
    domains.add("models");
  }

  if (domains.size === 0) domains.add(source.category === "engineering" ? "infrastructure" : "models");
  return [...domains];
}

export function inferContentTypes(item: RawItem): string[] {
  const text = `${item.title} ${item.summary}`;
  const types = new Set<string>();
  if (RESEARCH_PATTERNS.test(text)) types.add("research-paper");
  if (FUNDING_PATTERNS.test(text)) types.add(FUNDING_PATTERNS.test(text) && /acqui/i.test(text) ? "acquisition" : "funding");
  if (POLICY_PATTERNS.test(text)) types.add("policy");
  if (SAFETY_PATTERNS.test(text)) types.add("incident");
  if (/\b(benchmark|eval|leaderboard|sota)\b/i.test(text)) types.add("benchmark");
  if (/\b(changelog|release notes|what'?s new)\b/i.test(text)) types.add("changelog");
  if (RELEASE_PATTERNS.test(text)) types.add("release");
  if (types.size === 0) types.add("announcement");
  return [...types];
}

export function inferModalities(item: RawItem): string[] {
  const text = `${item.title} ${item.summary}`.toLowerCase();
  const modalities = new Set<string>();
  if (/\b(image|diffusion|render|photo|visual)\b/.test(text)) modalities.add("image");
  if (/\b(video|film|cinematic|sora|veo)\b/.test(text)) modalities.add("video");
  if (/\b(audio|voice|speech|music|tts)\b/.test(text)) modalities.add("audio");
  if (/\b(code|coding|program|developer|sdk)\b/.test(text)) modalities.add("code");
  if (modalities.size > 1) modalities.add("multimodal");
  if (modalities.size === 0) modalities.add("text");
  return [...modalities];
}

export function inferLifecycle(item: RawItem): string | undefined {
  const text = `${item.title} ${item.summary}`.toLowerCase();
  if (/\b(deprecated|sunset|retired|shut down)\b/.test(text)) return "deprecated";
  if (/\b(preview|beta|experimental|waitlist)\b/.test(text)) return "preview";
  if (/\b(generally available|ga\b|now available|launch|released)\b/.test(text)) return "ga";
  return undefined;
}

export function inferImpact(source: SourceRecord, item: RawItem): Impact {
  const text = `${item.title} ${item.summary}`;
  if (source.tier === 1 && source.official && (RELEASE_PATTERNS.test(text) || FUNDING_PATTERNS.test(text))) {
    return "major";
  }
  if (source.tier <= 2 && source.reputation >= 0.8) return "notable";
  return "minor";
}

export function inferAudience(item: RawItem): string[] {
  const text = `${item.title} ${item.summary}`.toLowerCase();
  const audience = new Set<string>();
  if (/\b(developer|engineer|code|api|sdk)\b/.test(text)) audience.add("engineers");
  if (/\b(research|paper|benchmark|dataset)\b/.test(text)) audience.add("researchers");
  if (/\b(product|feature|launch)\b/.test(text)) audience.add("product");
  if (/\b(enterprise|business|revenue|ceo)\b/.test(text)) audience.add("executives");
  if (audience.size === 0) audience.add("general");
  return [...audience];
}

export function impactScore(source: SourceRecord, item: RawItem, impact: Impact): number {
  const base = source.reputation;
  const tierBoost = source.tier === 1 ? 0.15 : source.tier === 2 ? 0.05 : 0;
  const impactBoost = impact === "major" ? 0.15 : impact === "notable" ? 0.05 : 0;
  const ageHours = Math.max(0, (Date.now() - new Date(item.publishedAt).getTime()) / 3_600_000);
  const freshness = Math.exp(-ageHours / 48);
  return Math.min(1, base * 0.5 + tierBoost + impactBoost + freshness * 0.2);
}
