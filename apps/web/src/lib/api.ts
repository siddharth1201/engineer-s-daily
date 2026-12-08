import type {
  Company,
  Concept,
  Edition,
  Lesson,
  NewsArticle,
  Path,
  Question,
  SearchResult,
} from "./types";

const API_URL =
  import.meta.env.PUBLIC_API_URL ??
  import.meta.env.API_URL ??
  (import.meta.env.DEV
    ? "http://127.0.0.1:8788"
    : "https://engineer-daily-api.openappworld.com");

async function getJson<T>(path: string, fallback: T): Promise<T> {
  try {
    const response = await fetch(`${API_URL}${path}`, {
      headers: { Accept: "application/json" },
    });
    if (!response.ok) return fallback;
    return (await response.json()) as T;
  } catch {
    return fallback;
  }
}

export function apiUrl(path: string): string {
  return `${API_URL}${path}`;
}

export interface HomePayload {
  edition: Edition | null;
  company: Company | null;
  concept: Concept | null;
  question: Question | null;
  fallbackNews: { articles: NewsArticle[]; total: number } | null;
}

export async function getHome(): Promise<HomePayload | null> {
  return getJson<HomePayload | null>("/api/home", null);
}

export async function getLatestEdition(): Promise<Edition | null> {
  return getJson<Edition | null>("/api/editions/latest", null);
}

/** ── Editorial review (admin) ──────────────────────────────────────────── */

export interface EditorialItem {
  id: string;
  title: string;
  summary: string;
  url: string;
  sourceName: string;
  whyItMatters: string | null;
  keyTakeaways: string[];
  reviewStatus: string;
  aiJobId: string | null;
  updatedAt: string;
}

export async function getEditorialQueue(token: string): Promise<{ items: EditorialItem[]; total: number } | null> {
  return getJsonWithAuth<{ items: EditorialItem[]; total: number } | null>(
    "/api/admin/editorial/queue?status=pending&limit=50",
    token,
    { items: [], total: 0 },
  );
}

export async function approveEditorialItem(
  token: string,
  id: string,
  body: { whyItMatters?: string; keyTakeaways?: string[] },
): Promise<boolean> {
  const response = await fetchWithAuth(`${API_URL}/api/admin/editorial/${encodeURIComponent(id)}/approve`, token, {
    method: "POST",
    body: JSON.stringify(body),
  });
  return response.ok;
}

export async function rejectEditorialItem(token: string, id: string): Promise<boolean> {
  const response = await fetchWithAuth(`${API_URL}/api/admin/editorial/${encodeURIComponent(id)}/reject`, token, {
    method: "POST",
  });
  return response.ok;
}

export async function approveEditionDrafts(token: string, date: string): Promise<boolean> {
  const response = await fetchWithAuth(`${API_URL}/api/admin/editorial/approve-edition`, token, {
    method: "POST",
    body: JSON.stringify({ date }),
  });
  return response.ok;
}

export async function publishEdition(token: string, date: string): Promise<boolean> {
  const response = await fetchWithAuth(`${API_URL}/api/admin/editions/${encodeURIComponent(date)}/publish`, token, {
    method: "POST",
    body: JSON.stringify({ force: true }),
  });
  return response.ok;
}

async function getJsonWithAuth<T>(path: string, token: string, fallback: T): Promise<T> {
  const response = await fetchWithAuth(`${API_URL}${path}`, token);
  if (!response.ok) return fallback;
  return (await response.json()) as T;
}

async function fetchWithAuth(input: string, token: string, init?: RequestInit): Promise<Response> {
  return fetch(input, {
    ...init,
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...(init?.headers ?? {}),
    },
  });
}

export interface ContentMeta {
  sources: number;
  companies: number;
  concepts: number;
  questions: number;
  lessons: number;
  paths: number;
}

export async function getContentMeta(): Promise<ContentMeta | null> {
  const response = await getJson<{ counts: ContentMeta } | null>("/api/content/meta", null);
  return response?.counts ?? null;
}

export async function getEdition(date: string): Promise<Edition | null> {
  return getJson<Edition | null>(`/api/editions/${encodeURIComponent(date)}`, null);
}

export async function getEditions(
  limit = 30,
): Promise<{ editions: { id: string; date: string; title: string; status: string }[]; total: number }> {
  return getJson("/api/editions?limit=" + limit, { editions: [], total: 0 });
}

export async function getNews(params: {
  category?: string;
  domain?: string;
  source?: string;
  q?: string;
  limit?: number;
  offset?: number;
} = {}): Promise<{ articles: NewsArticle[]; total: number }> {
  const search = new URLSearchParams();
  if (params.category) search.set("category", params.category);
  if (params.domain) search.set("domain", params.domain);
  if (params.source) search.set("source", params.source);
  if (params.q) search.set("q", params.q);
  if (params.limit) search.set("limit", String(params.limit));
  if (params.offset) search.set("offset", String(params.offset));
  const query = search.toString();
  return getJson(`/api/news${query ? `?${query}` : ""}`, { articles: [], total: 0 });
}

/** Repositories from the trending feed, curated on their own surface. */
export async function getRepos(limit = 60): Promise<{ articles: NewsArticle[]; total: number }> {
  return getNews({ source: "github-trending", limit });
}

/** A single story for the on-site reader. */
export async function getArticle(id: string): Promise<NewsArticle | null> {
  return getJson<NewsArticle | null>(`/api/news/${encodeURIComponent(id)}`, null);
}

/** Other sources covering the same cluster. */
export async function getCluster(id: string): Promise<{
  primary: NewsArticle | null;
  coverage: NewsArticle[];
  count: number;
} | null> {
  return getJson(`/api/news/clusters/${encodeURIComponent(id)}`, null);
}

export async function getCompanies(params: {
  q?: string;
  region?: string;
  sector?: string;
  limit?: number;
} = {}): Promise<{ companies: Company[] }> {
  const search = new URLSearchParams();
  if (params.q) search.set("q", params.q);
  if (params.region) search.set("region", params.region);
  if (params.sector) search.set("sector", params.sector);
  if (params.limit) search.set("limit", String(params.limit));
  const query = search.toString();
  return getJson(`/api/companies${query ? `?${query}` : ""}`, { companies: [] });
}

export async function getCompany(id: string): Promise<Company | null> {
  return getJson<Company | null>(`/api/companies/${encodeURIComponent(id)}`, null);
}

export async function getConcepts(): Promise<{ concepts: Concept[] }> {
  return getJson("/api/concepts?limit=200", { concepts: [] });
}

export async function getConcept(id: string): Promise<
  | (Concept & {
      lessons: Lesson[];
      inTheNews: { id: string; title: string; url: string; publishedAt: string; sourceName: string }[];
    })
  | null
> {
  return getJson(`/api/concepts/${encodeURIComponent(id)}`, null);
}

export async function getPaths(): Promise<{ paths: Path[] }> {
  return getJson("/api/paths", { paths: [] });
}

export async function getPath(slug: string): Promise<Path | null> {
  return getJson<Path | null>(`/api/paths/${encodeURIComponent(slug)}`, null);
}

export async function getLesson(slug: string): Promise<Lesson | null> {
  return getJson<Lesson | null>(`/api/lessons/${encodeURIComponent(slug)}`, null);
}

export async function getQuestions(params: {
  type?: string;
  difficulty?: string;
  limit?: number;
} = {}): Promise<{ questions: Question[] }> {
  const search = new URLSearchParams();
  if (params.type) search.set("type", params.type);
  if (params.difficulty) search.set("difficulty", params.difficulty);
  if (params.limit) search.set("limit", String(params.limit));
  const query = search.toString();
  return getJson(`/api/questions${query ? `?${query}` : ""}`, { questions: [] });
}

export async function getQuestion(id: string): Promise<Question | null> {
  return getJson<Question | null>(`/api/questions/${encodeURIComponent(id)}`, null);
}

export async function search(
  q: string,
  type?: string,
): Promise<{ query: string; results: SearchResult[]; total: number }> {
  const search = new URLSearchParams({ q });
  if (type) search.set("type", type);
  return getJson(`/api/search?${search.toString()}`, { query: q, results: [], total: 0 });
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export function shortDate(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export function relativeTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const hours = Math.max(0, (Date.now() - date.getTime()) / 3_600_000);
  if (hours < 1) return "just now";
  if (hours < 24) return `${Math.round(hours)}h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "yesterday" : `${days}d ago`;
}
