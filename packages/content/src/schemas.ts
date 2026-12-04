import { z } from "zod";

/**
 * Canonical content schemas.
 *
 * Everything the product publishes is validated against these schemas before
 * it reaches D1 or a worker. Content lives in `content/` as YAML/JSON/Markdown
 * and is compiled by `packages/content` into generated artifacts.
 */

export const slug = z
  .string()
  .min(2)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "must be a lowercase kebab-case slug");

export const isoDate = z
  .union([
    z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "must be YYYY-MM-DD"),
    z.date(),
  ])
  .transform((value) =>
    typeof value === "string" ? value : value.toISOString().slice(0, 10),
  );

export const isoDateTime = z
  .union([z.string().datetime({ offset: true }), z.date()])
  .transform((value) => (typeof value === "string" ? value : value.toISOString()));

export const url = z.string().url();

// ── AI taxonomy ────────────────────────────────────────────────────────────

export const AiDomain = z.enum([
  "research",
  "models",
  "products",
  "coding",
  "content",
  "agents",
  "infrastructure",
  "enterprise",
  "consumer",
  "safety",
  "policy",
  "open-source",
]);

export const ContentType = z.enum([
  "announcement",
  "release",
  "research-paper",
  "benchmark",
  "tutorial",
  "analysis",
  "opinion",
  "funding",
  "acquisition",
  "incident",
  "policy",
  "changelog",
]);

export const Modality = z.enum([
  "text",
  "image",
  "video",
  "audio",
  "code",
  "multimodal",
]);

export const Impact = z.enum(["major", "notable", "minor"]);

export const Lifecycle = z.enum([
  "announced",
  "preview",
  "ga",
  "deprecated",
  "retired",
]);

export const Audience = z.enum([
  "engineers",
  "researchers",
  "product",
  "executives",
  "general",
]);

export const ContentCategory = z.enum(["ai", "engineering"]);

export const SourceAdapter = z.enum([
  "rss",
  "atom",
  "json",
  "sitemap",
  "html",
  "github",
  "arxiv",
  "huggingface",
  "hn",
  "manual",
]);

export const SourceTier = z.union([z.literal(1), z.literal(2), z.literal(3)]);

// ── Source registry ────────────────────────────────────────────────────────

export const SourceSchema = z
  .object({
    id: slug,
    name: z.string().min(2).max(120),
    homepage: url,
    feedUrl: url.optional(),
    // Optional regex used by sitemap and HTML adapters to keep only article
    // URLs (for example, `/blog/`). Ignored by feed adapters.
    urlPattern: z.string().max(300).optional(),
    adapter: SourceAdapter,
    tier: SourceTier.default(2),
    category: ContentCategory.default("ai"),
    domains: z.array(AiDomain).default([]),
    official: z.boolean().default(false),
    active: z.boolean().default(true),
    reputation: z.number().min(0).max(1).default(0.7),
    fetchIntervalMinutes: z.number().int().min(5).max(1440).default(60),
    companySlug: slug.optional(),
    region: z.string().min(2).default("global"),
    notes: z.string().max(500).optional(),
    headers: z.record(z.string()).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.adapter !== "manual" && !value.feedUrl) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["feedUrl"],
        message: `feedUrl is required for adapter "${value.adapter}"`,
      });
    }
    if (value.category === "ai" && value.domains.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["domains"],
        message: "AI sources must declare at least one domain",
      });
    }
  });

export type Source = z.infer<typeof SourceSchema>;

// ── Companies ──────────────────────────────────────────────────────────────

export const CompanySourceSchema = z.object({
  title: z.string().min(2),
  url,
  publisher: z.string().optional(),
  accessedAt: isoDate.optional(),
});

export const CompanySchema = z.object({
  id: slug,
  name: z.string().min(1),
  logo: url.optional(),
  tagline: z.string().min(1),
  interestingFact: z.string().min(1),
  founded: z.number().int().min(1800).max(2100).optional(),
  founders: z.array(z.string()).default([]),
  hq: z
    .object({
      city: z.string().optional(),
      country: z.string().min(2),
    })
    .optional(),
  regions: z.array(z.string()).default(["global"]),
  sectors: z.array(z.string()).default([]),
  businessModel: z.string().default(""),
  techStack: z.array(z.string()).default([]),
  relatedConcepts: z.array(slug).default([]),
  relatedCompanies: z.array(slug).default([]),
  engineeringBlogUrl: url.optional(),
  openSourceProjects: z.array(z.string()).default([]),
  impactSummary: z.string().optional(),
  sources: z.array(CompanySourceSchema).default([]),
  lastReviewedAt: isoDate.optional(),
  status: z.enum(["draft", "reviewed", "published"]).default("published"),
});

export type Company = z.infer<typeof CompanySchema>;

// ── Concepts ───────────────────────────────────────────────────────────────

export const ConceptResourceSchema = z.object({
  title: z.string().min(2),
  url,
  type: z.enum(["article", "video", "book", "paper", "course"]),
});

export const ConceptSchema = z.object({
  id: slug,
  name: z.string().min(1),
  category: z.string().min(1),
  simpleExplanation: z.string().min(10),
  advancedExplanation: z.string().min(10),
  realWorldUsage: z.array(z.string()).default([]),
  interviewQuestions: z.array(z.string()).default([]),
  commonMistakes: z.array(z.string()).default([]),
  relatedConcepts: z.array(slug).default([]),
  companiesUsing: z.array(z.string()).default([]),
  resources: z.array(ConceptResourceSchema).default([]),
  lessonIds: z.array(slug).default([]),
  lastReviewedAt: isoDate.optional(),
  status: z.enum(["draft", "reviewed", "published"]).default("published"),
});

export type Concept = z.infer<typeof ConceptSchema>;

// ── Interview questions ────────────────────────────────────────────────────

export const QuestionType = z.enum([
  "leetcode",
  "system-design",
  "behavioral",
  "distributed-systems",
  "debugging",
]);

export const Difficulty = z.enum(["easy", "medium", "hard"]);

export const QuestionSchema = z.object({
  id: slug,
  question: z.string().min(10),
  type: QuestionType,
  difficulty: Difficulty,
  hint: z.string().default(""),
  rubric: z.string().optional(),
  companyTags: z.array(slug).default([]),
  conceptTags: z.array(slug).default([]),
  lastReviewedAt: isoDate.optional(),
  status: z.enum(["draft", "reviewed", "published"]).default("published"),
});

export type Question = z.infer<typeof QuestionSchema>;

// ── Curriculum ─────────────────────────────────────────────────────────────

export const LessonLevel = z.enum(["beginner", "intermediate", "advanced"]);

export const LessonFrontmatterSchema = z.object({
  id: slug,
  slug,
  title: z.string().min(3),
  pathId: slug,
  level: LessonLevel.default("intermediate"),
  estimatedMinutes: z.number().int().min(3).max(240).default(20),
  objectives: z.array(z.string()).min(1),
  concepts: z.array(slug).default([]),
  prerequisites: z.array(slug).default([]),
  sources: z.array(CompanySourceSchema).default([]),
  reviewedBy: z.string().optional(),
  lastReviewedAt: isoDate.optional(),
  status: z.enum(["draft", "reviewed", "published"]).default("draft"),
  version: z.number().int().min(1).default(1),
  tags: z.array(z.string()).default([]),
});

export type LessonFrontmatter = z.infer<typeof LessonFrontmatterSchema>;

export interface Lesson extends LessonFrontmatter {
  body: string;
  file: string;
}

export const PathItemSchema = z.object({
  lessonId: slug,
  position: z.number().int().min(1),
  optional: z.boolean().default(false),
});

export const PathSchema = z.object({
  id: slug,
  slug,
  title: z.string().min(3),
  audience: z.string().min(3),
  description: z.string().min(20),
  level: LessonLevel.default("intermediate"),
  estimatedHours: z.number().min(0.5).max(200).default(6),
  items: z.array(PathItemSchema).min(1),
  status: z.enum(["draft", "reviewed", "published"]).default("draft"),
  lastReviewedAt: isoDate.optional(),
});

export type Path = z.infer<typeof PathSchema>;

// ── News items (runtime shape, also used by fixtures) ──────────────────────

export const NewsItemSchema = z.object({
  id: z.string().min(1),
  canonicalUrl: url,
  title: z.string().min(3),
  sourceId: slug,
  sourceName: z.string(),
  author: z.string().optional(),
  publishedAt: isoDateTime,
  fetchedAt: isoDateTime,
  summary: z.string().max(2000).default(""),
  domains: z.array(AiDomain).min(1),
  contentTypes: z.array(ContentType).default([]),
  modalities: z.array(Modality).default([]),
  impact: Impact.default("notable"),
  lifecycle: Lifecycle.optional(),
  audience: z.array(Audience).default([]),
  entities: z.array(z.string()).default([]),
  clusterId: z.string().optional(),
  impactScore: z.number().min(0).max(1).default(0),
  whyItMatters: z.string().max(1000).optional(),
  keyTakeaways: z.array(z.string()).default([]),
  language: z.string().default("en"),
  wordCount: z.number().int().min(0).default(0),
  readTimeMinutes: z.number().int().min(1).default(1),
  status: z.enum(["new", "enriched", "reviewed", "rejected"]).default("new"),
});

export type NewsItem = z.infer<typeof NewsItemSchema>;

// ── Edition ────────────────────────────────────────────────────────────────

export const EditionItemSchema = z.object({
  section: z.string().min(1),
  position: z.number().int().min(1),
  articleId: z.string().optional(),
  newsItemId: z.string().optional(),
  headline: z.string().min(3),
  summary: z.string().default(""),
  whyItMatters: z.string().optional(),
  url,
  sourceName: z.string(),
  publishedAt: isoDateTime,
  domains: z.array(AiDomain).default([]),
  lessonIds: z.array(slug).default([]),
  conceptIds: z.array(slug).default([]),
});

export const EditionSchema = z.object({
  id: z.string().min(1),
  date: isoDate,
  status: z.enum(["draft", "reviewed", "published", "archived"]),
  title: z.string().min(3),
  briefingMd: z.string().default(""),
  sections: z.array(
    z.object({
      id: z.string().min(1),
      title: z.string().min(1),
      position: z.number().int().min(1),
    })
  ),
  items: z.array(EditionItemSchema),
  companyId: slug.optional(),
  conceptId: slug.optional(),
  questionId: slug.optional(),
  publishedAt: isoDateTime.optional(),
});

export type Edition = z.infer<typeof EditionSchema>;

// ── Aggregate ──────────────────────────────────────────────────────────────

export interface ContentBundle {
  sources: Source[];
  companies: Company[];
  concepts: Concept[];
  questions: Question[];
  lessons: Lesson[];
  paths: Path[];
}
