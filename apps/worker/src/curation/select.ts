import type { AiDomain, ArticleRow, Category } from "../types";
import { jaccardSimilarity, trigrams } from "../lib/hash";
import { recencyScore } from "../lib/date";
import { isRepoSource } from "../lib/sources";

export interface Candidate extends ArticleRow {
  reputation: number;
  tier: number;
  official: number;
}

export interface SelectedArticle extends Candidate {
  score: number;
  primaryDomain: AiDomain;
  sectionKey: string;
  clusterId: string;
  clusterSize: number;
}

const DOMAIN_PRIORITY: AiDomain[] = [
  "products",
  "models",
  "research",
  "coding",
  "agents",
  "infrastructure",
  "content",
  "enterprise",
  "safety",
  "policy",
  "consumer",
  "open-source",
];

const DOMAIN_LABELS: Record<AiDomain, string> = {
  research: "Research",
  models: "Models & training",
  products: "Products & launches",
  coding: "Coding & developer tools",
  content: "Content creation",
  agents: "Agents & automation",
  infrastructure: "Infrastructure & hardware",
  enterprise: "Enterprise & productivity",
  consumer: "Consumer",
  safety: "Safety & incidents",
  policy: "Policy & governance",
  "open-source": "Open source",
};

export function domainLabel(domain: AiDomain): string {
  return DOMAIN_LABELS[domain] ?? domain;
}

function parseDomains(article: ArticleRow): AiDomain[] {
  try {
    const parsed = JSON.parse(article.domains_json) as AiDomain[];
    return parsed.length ? parsed : ["models"];
  } catch {
    return ["models"];
  }
}

export function pickPrimaryDomain(domains: AiDomain[]): AiDomain {
  for (const domain of DOMAIN_PRIORITY) {
    if (domains.includes(domain)) return domain;
  }
  return domains[0] ?? "models";
}

const LOW_SIGNAL_PATTERNS: { pattern: RegExp; weight: number }[] = [
  { pattern: /\b(unlock|unlocks|empower|empowers|revolutioni[sz]|game[- ]chang|seamless|supercharg)\b/i, weight: 0.1 },
  { pattern: /\b(partnership|partners with|teams up|collaborat(e|es|ion) with|expands? partnership)\b/i, weight: 0.12 },
  { pattern: /\b(you can now|now you can|here'?s how|how to|tips|tricks|guide to|explainer)\b/i, weight: 0.08 },
  { pattern: /\b(scandal|drama|timeline|feud|backlash|slams|blasts|says|claims)\b/i, weight: 0.12 },
  { pattern: /\b(best|top \d+|review|hands[- ]on|deal|discount|gift guide)\b/i, weight: 0.1 },
  { pattern: /\b(raises? \$|series [a-e]\b|valuation|acquires?|acquisition)\b/i, weight: 0.06 },
  { pattern: /\b(opinion|why i|i tried|my take|week in review|roundup|podcast|newsletter)\b/i, weight: 0.08 },
  { pattern: /\b(now supports?|now available|streamlined|overview page|changelog|release notes|what'?s new)\b/i, weight: 0.2 },
  { pattern: /\b(case study|customer story|success story|reduces? .* by \d+|saves? .* percent)\b/i, weight: 0.18 },
  { pattern: /\b(generally available|announc(e|es|ed|ing|ement)|unveil(s|ed)?|introduc(e|es|ed|ing)|launch(es|ed|ing)?|debuts?|available today)\b/i, weight: 0.14 },
  { pattern: /\b(show hn|ask hn|press release|sponsored)\b/i, weight: 0.08 },
  { pattern: /\b(customers? cite|roi\b|return on investment|\d+% (roi|faster|lower|more|less)|saves? \$)\b/i, weight: 0.2 },
  { pattern: /\b(roundtables?|predictions?|what'?s next|year in review|2027)\b/i, weight: 0.16 },
  { pattern: /\b(is now included|now included|included for every|free for every|available to every|at no cost)\b/i, weight: 0.18 },
];

const HIGH_SIGNAL_PATTERNS =
  /\b(open[- ]source|open[- ]weight|benchmark|state of the art|sota|architecture|postmortem|incident|outage|migration|scaling|latency|throughput|cost|security|vulnerab|protocol|specification|standard|dataset|evaluation|paper|ablation|consistency|availability|partition|consensus|lessons? learned|deep dive|trade-?offs?|rewrote|optimiz)\b/i;

// Titles that are API reference pages, changelog fragments, or opaque IDs.
const API_DOC_TITLE =
  /^(create|list|get|update|delete|retrieve|upload|download|search|generate|run|batch|fine-?tune|moderate|cancel)\b/i;
const OPAQUE_TITLE = /^(news|post|article|blog|page|item)?[-_ ]?\d{4,}$/i;
const GENERIC_TITLE =
  /\b(team updates?|newsletter|weekly digest|monthly digest|roundtables?|live blog|what to expect|partnerships?|company \+ culture|people stories)\b/i;

export function isJunkTitle(title: string): boolean {
  const value = title.trim();
  return (
    API_DOC_TITLE.test(value) ||
    OPAQUE_TITLE.test(value) ||
    GENERIC_TITLE.test(value) ||
    value.split(/\s+/).length < 2
  );
}

function signalAdjustment(article: Candidate): number {
  const text = `${article.title} ${article.summary ?? ""}`;
  let penalty = 0;
  for (const rule of LOW_SIGNAL_PATTERNS) {
    if (rule.pattern.test(text)) penalty += rule.weight;
  }
  // Question headlines are usually analysis or engagement bait rather than news.
  if (article.title.trim().endsWith("?")) penalty += 0.05;
  penalty = Math.min(penalty, 0.4);

  if ((article.summary ?? "").trim().length < 60) penalty += 0.08;

  let boost = 0;
  if (HIGH_SIGNAL_PATTERNS.test(text)) boost += 0.06;
  if (article.impact === "major") boost += 0.04;
  if (article.impact === "minor") penalty += 0.05;
  return boost - penalty;
}

function scoreArticle(article: Candidate): number {
  const recency = recencyScore(article.published_at, 24);
  const reputation = article.reputation ?? 0.7;
  const tierBoost = article.tier === 1 ? 0.08 : article.tier === 2 ? 0.03 : 0;
  const officialBoost = article.official ? 0.04 : 0;
  return Math.max(
    0,
    recency * 0.35 +
      (article.impact_score ?? 0) * 0.3 +
      reputation * 0.2 +
      tierBoost +
      officialBoost +
      signalAdjustment(article),
  );
}

interface Cluster {
  id: string;
  representative: Candidate;
  members: Candidate[];
  score: number;
}

function clusterCandidates(candidates: Candidate[]): Cluster[] {
  const sorted = [...candidates].sort((a, b) => scoreArticle(b) - scoreArticle(a));
  const clusters: Cluster[] = [];

  for (const candidate of sorted) {
    const candidateTrigrams = trigrams(candidate.title);
    let best: Cluster | undefined;
    let bestSimilarity = 0;
    for (const cluster of clusters) {
      const similarity = jaccardSimilarity(candidateTrigrams, trigrams(cluster.representative.title));
      if (similarity >= 0.55 && similarity > bestSimilarity) {
        best = cluster;
        bestSimilarity = similarity;
      }
    }
    if (best) {
      best.members.push(candidate);
    } else {
      clusters.push({
        id: `cluster-${candidate.id}`,
        representative: candidate,
        members: [candidate],
        score: scoreArticle(candidate),
      });
    }
  }

  // Coverage is a signal: a story independently reported by several sources is
  // more likely to matter than a single press release.
  for (const cluster of clusters) {
    const base = Math.max(...cluster.members.map((member) => scoreArticle(member)));
    const distinctSources = new Set(cluster.members.map((member) => member.source_id)).size;
    cluster.score = base + Math.min(distinctSources, 4) * 0.02;
  }

  return clusters.sort((a, b) => b.score - a.score);
}

function toSelected(cluster: Cluster, category: Category): SelectedArticle {
  const article = cluster.representative;
  const domains = parseDomains(article);
  const primaryDomain = category === "engineering" ? "infrastructure" : pickPrimaryDomain(domains);
  return {
    ...article,
    score: cluster.score,
    primaryDomain,
    sectionKey: category === "engineering" ? "engineering" : "ai",
    clusterId: cluster.id,
    clusterSize: cluster.members.length,
  };
}

function companyKey(article: Candidate): string {
  return article.source_id;
}

function selectDiverse(
  clusters: Cluster[],
  options: { category: Category; max: number },
): SelectedArticle[] {
  const selected: SelectedArticle[] = [];
  const usedSources = new Map<string, number>();
  const usedDomains = new Set<AiDomain>();

  // Independent outlets can contribute two angles; a vendor blog gets one slot
  // so a single PR push cannot dominate the edition.
  const canUse = (candidate: Candidate) => {
    const limit = candidate.official ? 1 : 2;
    return (usedSources.get(companyKey(candidate)) ?? 0) < limit;
  };

  const take = (cluster: Cluster) => {
    const article = toSelected(cluster, options.category);
    selected.push(article);
    usedDomains.add(article.primaryDomain);
    usedSources.set(
      companyKey(cluster.representative),
      (usedSources.get(companyKey(cluster.representative)) ?? 0) + 1,
    );
  };

  // Pass 1: one story per domain, in priority order, to guarantee breadth.
  if (options.category === "ai") {
    for (const domain of DOMAIN_PRIORITY) {
      if (selected.length >= options.max) break;
      if (usedDomains.has(domain)) continue;
      const cluster = clusters.find((candidate) => {
        if (!canUse(candidate.representative)) return false;
        return pickPrimaryDomain(parseDomains(candidate.representative)) === domain;
      });
      if (cluster) take(cluster);
    }
  }

  // Pass 2: fill remaining slots by score. Never starve the edition just
  // because one domain dominates the news cycle.
  for (const cluster of clusters) {
    if (selected.length >= options.max) break;
    if (selected.some((article) => article.clusterId === cluster.id)) continue;
    if (!canUse(cluster.representative)) continue;
    take(cluster);
  }

  return selected;
}

export interface SelectionResult {
  ai: SelectedArticle[];
  engineering: SelectedArticle[];
  clusters: Cluster[];
}

export function selectForEdition(candidates: Candidate[]): SelectionResult {
  // Drop reference pages, changelog fragments and opaque IDs before scoring so
  // they can never win a slot just by being recent.
  const usable = candidates.filter(
    (article) => !isJunkTitle(article.title) && !isRepoSource(article.source_id),
  );
  const aiCandidates = usable.filter((article) => article.category === "ai");
  const engineeringCandidates = usable.filter((article) => article.category === "engineering");

  const aiClusters = clusterCandidates(aiCandidates);
  const engineeringClusters = clusterCandidates(engineeringCandidates);

  return {
    ai: selectDiverse(aiClusters, { category: "ai", max: 8 }),
    engineering: selectDiverse(engineeringClusters, { category: "engineering", max: 5 }),
    clusters: [...aiClusters, ...engineeringClusters],
  };
}

export function sectionTitle(sectionKey: string): string {
  if (sectionKey === "engineering") return "Engineering & systems";
  if (sectionKey === "ai") return "Today in AI";
  const domain = sectionKey.replace(/^ai\./, "") as AiDomain;
  return domainLabel(domain);
}
