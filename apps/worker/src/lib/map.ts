import type { ArticleRow } from "../types";

export function parseJson<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export function mapArticle(row: ArticleRow) {
  return {
    id: row.id,
    title: row.title,
    url: row.canonical_url,
    author: row.author,
    source: {
      id: row.source_id,
      name: row.source_name ?? row.source_id,
    },
    publishedAt: row.published_at,
    fetchedAt: row.fetched_at,
    summary: row.summary,
    category: row.category,
    domains: parseJson<string[]>(row.domains_json, []),
    contentTypes: parseJson<string[]>(row.content_types_json, []),
    modalities: parseJson<string[]>(row.modalities_json, []),
    impact: row.impact,
    lifecycle: row.lifecycle,
    audience: parseJson<string[]>(row.audience_json, []),
    entities: parseJson<string[]>(row.entities_json, []),
    clusterId: row.cluster_id,
    impactScore: row.impact_score,
    whyItMatters: row.why_it_matters,
    keyTakeaways: parseJson<string[]>(row.key_takeaways_json, []),
    readTimeMinutes: row.read_time_minutes,
    status: row.status,
    reviewStatus: row.review_status,
  };
}

export function mapCompany(row: Record<string, unknown>) {
  return {
    id: row.id,
    name: row.name,
    logo: row.logo,
    tagline: row.tagline,
    interestingFact: row.interesting_fact,
    founded: row.founded,
    founders: parseJson<string[]>(row.founders_json as string, []),
    hq: row.hq_country
      ? { city: row.hq_city, country: row.hq_country }
      : undefined,
    regions: parseJson<string[]>(row.regions_json as string, []),
    sectors: parseJson<string[]>(row.sectors_json as string, []),
    businessModel: row.business_model,
    techStack: parseJson<string[]>(row.tech_stack_json as string, []),
    engineeringBlogUrl: row.engineering_blog_url,
    openSourceProjects: parseJson<string[]>(row.open_source_projects_json as string, []),
    impactSummary: row.impact_summary,
    sources: parseJson<unknown[]>(row.sources_json as string, []),
    lastReviewedAt: row.last_reviewed_at,
    status: row.status,
  };
}

export function mapConcept(row: Record<string, unknown>) {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    simpleExplanation: row.simple_explanation,
    advancedExplanation: row.advanced_explanation,
    realWorldUsage: parseJson<string[]>(row.real_world_usage_json as string, []),
    interviewQuestions: parseJson<string[]>(row.interview_questions_json as string, []),
    commonMistakes: parseJson<string[]>(row.common_mistakes_json as string, []),
    relatedConcepts: parseJson<string[]>(row.related_concepts_json as string, []),
    companiesUsing: parseJson<string[]>(row.companies_using_json as string, []),
    resources: parseJson<unknown[]>(row.resources_json as string, []),
    lessonIds: parseJson<string[]>(row.lesson_ids_json as string, []),
    lastReviewedAt: row.last_reviewed_at,
    status: row.status,
  };
}

export function mapQuestion(row: Record<string, unknown>) {
  return {
    id: row.id,
    question: row.question,
    type: row.type,
    difficulty: row.difficulty,
    hint: row.hint,
    rubric: row.rubric,
    companyTags: parseJson<string[]>(row.company_tags_json as string, []),
    conceptTags: parseJson<string[]>(row.concept_tags_json as string, []),
    lastReviewedAt: row.last_reviewed_at,
    status: row.status,
  };
}

export function mapLesson(row: Record<string, unknown>, includeBody = false) {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    pathId: row.path_id,
    level: row.level,
    estimatedMinutes: row.estimated_minutes,
    ...(includeBody ? { bodyMd: row.body_md } : {}),
    objectives: parseJson<string[]>(row.objectives_json as string, []),
    concepts: parseJson<string[]>(row.concepts_json as string, []),
    prerequisites: parseJson<string[]>(row.prerequisites_json as string, []),
    sources: parseJson<unknown[]>(row.sources_json as string, []),
    reviewedBy: row.reviewed_by,
    lastReviewedAt: row.last_reviewed_at,
    status: row.status,
    version: row.version,
    tags: parseJson<string[]>(row.tags_json as string, []),
  };
}

export function mapPath(row: Record<string, unknown>) {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    audience: row.audience,
    description: row.description,
    level: row.level,
    estimatedHours: row.estimated_hours,
    status: row.status,
    lastReviewedAt: row.last_reviewed_at,
  };
}
