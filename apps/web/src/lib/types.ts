export interface EditionItem {
  id: string;
  section_key: string;
  position: number;
  article_id: string | null;
  headline: string;
  summary: string;
  why_it_matters: string | null;
  url: string;
  source_name: string;
  published_at: string;
  domains_json: string;
  lesson_ids_json: string;
  concept_ids_json: string;
  source_id?: string | null;
  company_slug?: string | null;
  read_time_minutes?: number | null;
}

export interface Edition {
  id: string;
  date: string;
  status: string;
  title: string;
  briefing_md: string;
  company_id: string | null;
  concept_id: string | null;
  question_id: string | null;
  published_at: string | null;
  sections: { section_key: string; title: string; position: number }[];
  items: EditionItem[];
}

export interface NewsArticle {
  id: string;
  title: string;
  url: string;
  author: string | null;
  source: { id: string; name: string };
  publishedAt: string;
  fetchedAt: string;
  summary: string;
  category: "ai" | "engineering";
  domains: string[];
  contentTypes: string[];
  modalities: string[];
  impact: "major" | "notable" | "minor";
  lifecycle: string | null;
  audience: string[];
  entities: string[];
  clusterId: string | null;
  impactScore: number;
  whyItMatters: string | null;
  keyTakeaways: string[];
  readTimeMinutes: number;
  status: string;
  reviewStatus: string;
}

export interface Company {
  id: string;
  name: string;
  logo: string | null;
  tagline: string;
  interestingFact: string;
  founded: number | null;
  founders: string[];
  hq?: { city: string | null; country: string } | null;
  regions: string[];
  sectors: string[];
  businessModel: string;
  techStack: string[];
  engineeringBlogUrl: string | null;
  openSourceProjects: string[];
  impactSummary: string | null;
  lastReviewedAt: string | null;
  status: string;
  relatedConcepts?: string[];
  relatedCompanies?: string[];
}

export interface Concept {
  id: string;
  name: string;
  category: string;
  simpleExplanation: string;
  advancedExplanation: string;
  realWorldUsage: string[];
  interviewQuestions: string[];
  commonMistakes: string[];
  relatedConcepts: string[];
  companiesUsing: string[];
  lessonIds: string[];
  resources: { title: string; url: string; type: string }[];
  lastReviewedAt: string | null;
}

export interface Lesson {
  id: string;
  slug: string;
  title: string;
  pathId: string;
  level: string;
  estimatedMinutes: number;
  bodyMd?: string;
  objectives: string[];
  concepts: string[];
  prerequisites: string[];
  sources: { title: string; url: string; publisher?: string }[];
  reviewedBy: string | null;
  lastReviewedAt: string | null;
  status: string;
  version: number;
  tags: string[];
  path?: Path | null;
  inTheNews?: { id: string; title: string; url: string; publishedAt: string; sourceName: string }[];
}

export interface Path {
  id: string;
  slug: string;
  title: string;
  audience: string;
  description: string;
  level: string;
  estimatedHours: number;
  status: string;
  lastReviewedAt: string | null;
  items?: { position: number; optional: boolean; lesson: Lesson }[];
}

export interface Question {
  id: string;
  question: string;
  type: string;
  difficulty: string;
  hint: string;
  rubric: string | null;
  companyTags: string[];
  conceptTags: string[];
}

export interface SearchResult {
  id: string;
  type: string;
  title: string;
  snippet: string;
  href: string | null;
}

export const DOMAIN_LABELS: Record<string, string> = {
  research: "Research",
  models: "Models",
  products: "Products & launches",
  coding: "Coding",
  content: "Content",
  agents: "Agents",
  infrastructure: "Infrastructure",
  enterprise: "Enterprise",
  consumer: "Consumer",
  safety: "Safety",
  policy: "Policy",
  "open-source": "Open source",
};

/**
 * Categorical tones. Each tone is a *content family*, never an action:
 * actions, saved state, and streaks stay on the brand rust accent.
 * Every tone is rendered alongside a text label and meets WCAG AA against
 * its soft background in both light and dark themes.
 */
export const DOMAIN_TONES: Record<string, string> = {
  products: "amber",
  models: "violet",
  research: "indigo",
  coding: "cyan",
  agents: "emerald",
  infrastructure: "blue",
  content: "pink",
  enterprise: "slate",
  consumer: "orange",
  safety: "red",
  policy: "stone",
  "open-source": "lime",
};

export const SECTION_TONES: Record<string, string> = {
  today: "violet",
  news: "slate",
  repos: "amber",
  companies: "blue",
  concepts: "green",
  practice: "rose",
  learn: "sky",
  saved: "rust",
  personalize: "rust",
  archive: "stone",
  search: "slate",
  about: "violet",
};

export const QUESTION_TONES: Record<string, string> = {
  "system-design": "rose",
  leetcode: "cyan",
  "distributed-systems": "teal",
  behavioral: "amber",
  debugging: "red",
};

export function toneForDomain(domain: string | null | undefined): string {
  return (domain && DOMAIN_TONES[domain]) || "slate";
}

export function toneForSection(section: string | null | undefined): string {
  return (section && SECTION_TONES[section]) || "slate";
}

export function parseJsonArray(value: string | null | undefined): string[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}
