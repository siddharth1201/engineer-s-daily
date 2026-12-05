import type { Env } from "../types";
import {
  contentCounts,
  seedCompanies,
  seedConcepts,
  seedLessons,
  seedPaths,
  seedQuestions,
  seedSources,
} from "./registry";

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

async function runBatched(db: D1Database, statements: D1PreparedStatement[]): Promise<void> {
  for (const batch of chunk(statements, 50)) {
    await db.batch(batch);
  }
}

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

export async function seedContent(env: Env): Promise<typeof contentCounts> {
  const statements: D1PreparedStatement[] = [];

  // Git is the source of truth for the registry: a source removed from
  // `content/sources/` is deactivated here rather than left running forever.
  statements.push(env.DB.prepare("UPDATE sources SET active = 0"));

  // Content validation reports dangling references as warnings so legacy content
  // can be cleaned up incrementally. Filter them here: D1 enforces foreign keys
  // and INSERT OR IGNORE does not suppress FK violations.
  const companyIds = new Set(seedCompanies.map((company) => company.id));
  const conceptIds = new Set(seedConcepts.map((concept) => concept.id));
  const lessonIds = new Set(seedLessons.map((lesson) => lesson.id));

  for (const source of seedSources) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO sources
          (id, name, homepage, feed_url, url_pattern, adapter, tier, category, domains_json,
           official, active, reputation, fetch_interval_minutes, company_slug,
           region, headers_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           homepage = excluded.homepage,
           feed_url = excluded.feed_url,
           url_pattern = excluded.url_pattern,
           adapter = excluded.adapter,
           tier = excluded.tier,
           category = excluded.category,
           domains_json = excluded.domains_json,
           official = excluded.official,
           active = excluded.active,
           reputation = excluded.reputation,
           fetch_interval_minutes = excluded.fetch_interval_minutes,
           company_slug = excluded.company_slug,
           region = excluded.region,
           headers_json = excluded.headers_json,
           updated_at = ${NOW}`,
      ).bind(
        source.id,
        source.name,
        source.homepage,
        source.feedUrl ?? null,
        source.urlPattern ?? null,
        source.adapter,
        source.tier,
        source.category,
        JSON.stringify(source.domains),
        source.official ? 1 : 0,
        source.active ? 1 : 0,
        source.reputation,
        source.fetchIntervalMinutes,
        source.companySlug ?? null,
        source.region,
        source.headers ? JSON.stringify(source.headers) : null,
      ),
    );
  }

  for (const company of seedCompanies) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO companies
          (id, name, logo, tagline, interesting_fact, founded, founders_json,
           hq_city, hq_country, regions_json, sectors_json, business_model,
           tech_stack_json, engineering_blog_url, open_source_projects_json,
           impact_summary, sources_json, last_reviewed_at, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           logo = excluded.logo,
           tagline = excluded.tagline,
           interesting_fact = excluded.interesting_fact,
           founded = excluded.founded,
           founders_json = excluded.founders_json,
           hq_city = excluded.hq_city,
           hq_country = excluded.hq_country,
           regions_json = excluded.regions_json,
           sectors_json = excluded.sectors_json,
           business_model = excluded.business_model,
           tech_stack_json = excluded.tech_stack_json,
           engineering_blog_url = excluded.engineering_blog_url,
           open_source_projects_json = excluded.open_source_projects_json,
           impact_summary = excluded.impact_summary,
           sources_json = excluded.sources_json,
           last_reviewed_at = excluded.last_reviewed_at,
           status = excluded.status,
           updated_at = ${NOW}`,
      ).bind(
        company.id,
        company.name,
        company.logo ?? null,
        company.tagline,
        company.interestingFact,
        company.founded ?? null,
        JSON.stringify(company.founders),
        company.hq?.city ?? null,
        company.hq?.country ?? null,
        JSON.stringify(company.regions),
        JSON.stringify(company.sectors),
        company.businessModel,
        JSON.stringify(company.techStack),
        company.engineeringBlogUrl ?? null,
        JSON.stringify(company.openSourceProjects),
        company.impactSummary ?? null,
        JSON.stringify(company.sources),
        company.lastReviewedAt ?? null,
        company.status,
      ),
    );
  }

  for (const concept of seedConcepts) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO concepts
          (id, name, category, simple_explanation, advanced_explanation,
           real_world_usage_json, interview_questions_json, common_mistakes_json,
           related_concepts_json, companies_using_json, resources_json,
           lesson_ids_json, last_reviewed_at, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           category = excluded.category,
           simple_explanation = excluded.simple_explanation,
           advanced_explanation = excluded.advanced_explanation,
           real_world_usage_json = excluded.real_world_usage_json,
           interview_questions_json = excluded.interview_questions_json,
           common_mistakes_json = excluded.common_mistakes_json,
           related_concepts_json = excluded.related_concepts_json,
           companies_using_json = excluded.companies_using_json,
           resources_json = excluded.resources_json,
           lesson_ids_json = excluded.lesson_ids_json,
           last_reviewed_at = excluded.last_reviewed_at,
           status = excluded.status`,
      ).bind(
        concept.id,
        concept.name,
        concept.category,
        concept.simpleExplanation,
        concept.advancedExplanation,
        JSON.stringify(concept.realWorldUsage),
        JSON.stringify(concept.interviewQuestions),
        JSON.stringify(concept.commonMistakes),
        JSON.stringify(concept.relatedConcepts),
        JSON.stringify(concept.companiesUsing),
        JSON.stringify(concept.resources),
        JSON.stringify(concept.lessonIds),
        concept.lastReviewedAt ?? null,
        concept.status,
      ),
    );
  }

  for (const question of seedQuestions) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO questions
          (id, question, type, difficulty, hint, rubric, company_tags_json,
           concept_tags_json, last_reviewed_at, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           question = excluded.question,
           type = excluded.type,
           difficulty = excluded.difficulty,
           hint = excluded.hint,
           rubric = excluded.rubric,
           company_tags_json = excluded.company_tags_json,
           concept_tags_json = excluded.concept_tags_json,
           last_reviewed_at = excluded.last_reviewed_at,
           status = excluded.status`,
      ).bind(
        question.id,
        question.question,
        question.type,
        question.difficulty,
        question.hint,
        question.rubric ?? null,
        JSON.stringify(question.companyTags),
        JSON.stringify(question.conceptTags),
        question.lastReviewedAt ?? null,
        question.status,
      ),
    );
  }

  for (const path of seedPaths) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO paths
          (id, slug, title, audience, description, level, estimated_hours, status, last_reviewed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           slug = excluded.slug,
           title = excluded.title,
           audience = excluded.audience,
           description = excluded.description,
           level = excluded.level,
           estimated_hours = excluded.estimated_hours,
           status = excluded.status,
           last_reviewed_at = excluded.last_reviewed_at`,
      ).bind(
        path.id,
        path.slug,
        path.title,
        path.audience,
        path.description,
        path.level,
        path.estimatedHours,
        path.status,
        path.lastReviewedAt ?? null,
      ),
    );
  }

  for (const lesson of seedLessons) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO lessons
          (id, slug, title, path_id, level, estimated_minutes, body_md,
           objectives_json, concepts_json, prerequisites_json, sources_json,
           reviewed_by, last_reviewed_at, status, version, tags_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           slug = excluded.slug,
           title = excluded.title,
           path_id = excluded.path_id,
           level = excluded.level,
           estimated_minutes = excluded.estimated_minutes,
           body_md = excluded.body_md,
           objectives_json = excluded.objectives_json,
           concepts_json = excluded.concepts_json,
           prerequisites_json = excluded.prerequisites_json,
           sources_json = excluded.sources_json,
           reviewed_by = excluded.reviewed_by,
           last_reviewed_at = excluded.last_reviewed_at,
           status = excluded.status,
           version = excluded.version,
           tags_json = excluded.tags_json`,
      ).bind(
        lesson.id,
        lesson.slug,
        lesson.title,
        lesson.pathId,
        lesson.level,
        lesson.estimatedMinutes,
        lesson.body,
        JSON.stringify(lesson.objectives),
        JSON.stringify(lesson.concepts),
        JSON.stringify(lesson.prerequisites),
        JSON.stringify(lesson.sources),
        lesson.reviewedBy ?? null,
        lesson.lastReviewedAt ?? null,
        lesson.status,
        lesson.version,
        JSON.stringify(lesson.tags),
      ),
    );
  }

  // Join tables are rebuilt per parent so deletions in Git propagate.
  for (const path of seedPaths) {
    statements.push(env.DB.prepare("DELETE FROM path_items WHERE path_id = ?").bind(path.id));
    for (const item of path.items) {
      if (!lessonIds.has(item.lessonId)) continue;
      statements.push(
        env.DB.prepare(
          "INSERT INTO path_items (path_id, lesson_id, position, optional) VALUES (?, ?, ?, ?)",
        ).bind(path.id, item.lessonId, item.position, item.optional ? 1 : 0),
      );
    }
  }

  for (const lesson of seedLessons) {
    statements.push(
      env.DB.prepare("DELETE FROM lesson_concepts WHERE lesson_id = ?").bind(lesson.id),
    );
    for (const conceptId of lesson.concepts) {
      if (!conceptIds.has(conceptId)) continue;
      statements.push(
        env.DB.prepare(
          "INSERT OR IGNORE INTO lesson_concepts (lesson_id, concept_id) VALUES (?, ?)",
        ).bind(lesson.id, conceptId),
      );
    }
  }

  for (const concept of seedConcepts) {
    statements.push(
      env.DB.prepare("DELETE FROM concept_relations WHERE from_id = ?").bind(concept.id),
    );
    for (const related of concept.relatedConcepts) {
      if (!conceptIds.has(related)) continue;
      statements.push(
        env.DB.prepare(
          "INSERT OR IGNORE INTO concept_relations (from_id, to_id) VALUES (?, ?)",
        ).bind(concept.id, related),
      );
    }
  }

  for (const company of seedCompanies) {
    statements.push(
      env.DB.prepare("DELETE FROM company_relations WHERE from_id = ?").bind(company.id),
      env.DB.prepare("DELETE FROM company_concepts WHERE company_id = ?").bind(company.id),
    );
    for (const related of company.relatedCompanies) {
      if (!companyIds.has(related)) continue;
      statements.push(
        env.DB.prepare(
          "INSERT OR IGNORE INTO company_relations (from_id, to_id) VALUES (?, ?)",
        ).bind(company.id, related),
      );
    }
    for (const conceptId of company.relatedConcepts) {
      if (!conceptIds.has(conceptId)) continue;
      statements.push(
        env.DB.prepare(
          "INSERT OR IGNORE INTO company_concepts (company_id, concept_id) VALUES (?, ?)",
        ).bind(company.id, conceptId),
      );
    }
  }

  // Search index for the Git-backed library. Articles index themselves during
  // ingestion, so only rebuild the editorial entity types here.
  statements.push(
    // FTS rowids map 1:1 to search_documents.rowid, so this avoids a scan of
    // the UNINDEXED FTS id column.
    env.DB.prepare(
      `DELETE FROM search_fts
       WHERE rowid IN (
         SELECT rowid FROM search_documents
         WHERE type IN ('company','concept','lesson','path')
       )`,
    ),
    env.DB.prepare(
      "DELETE FROM search_documents WHERE type IN ('company','concept','lesson','path')",
    ),
  );

  const indexEntry = (
    type: string,
    entityId: string,
    title: string,
    body: string,
    metadata: Record<string, unknown>,
  ) => {
    const docId = `${type}:${entityId}`;
    statements.push(
      env.DB.prepare(
        `INSERT INTO search_documents (id, type, entity_id, title, body, metadata_json)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).bind(docId, type, entityId, title, body, JSON.stringify(metadata)),
      env.DB.prepare(
        `INSERT INTO search_fts (rowid, id, type, entity_id, title, body, metadata)
         SELECT rowid, id, type, entity_id, title, body, metadata_json
         FROM search_documents WHERE id = ?`,
      ).bind(docId),
    );
  };

  for (const company of seedCompanies) {
    indexEntry(
      "company",
      company.id,
      company.name,
      [company.tagline, company.interestingFact, company.impactSummary, company.businessModel]
        .filter(Boolean)
        .join(" "),
      { href: `/companies/${company.id}`, sectors: company.sectors },
    );
  }

  for (const concept of seedConcepts) {
    indexEntry(
      "concept",
      concept.id,
      concept.name,
      [concept.simpleExplanation, concept.advancedExplanation, ...concept.realWorldUsage].join(" "),
      { href: `/concepts/${concept.id}`, category: concept.category },
    );
  }

  for (const lesson of seedLessons) {
    indexEntry(
      "lesson",
      lesson.slug,
      lesson.title,
      [lesson.title, ...lesson.objectives, lesson.body].join(" "),
      { href: `/learn/lesson/${lesson.slug}`, level: lesson.level },
    );
  }

  for (const path of seedPaths) {
    indexEntry("path", path.slug, path.title, [path.description, path.audience].join(" "), {
      href: `/learn/${path.slug}`,
      level: path.level,
    });
  }

  await runBatched(env.DB, statements);
  return contentCounts;
}

export async function seedIfEmpty(env: Env): Promise<boolean> {
  const row = await env.DB.prepare("SELECT COUNT(*) AS count FROM sources").first<{ count: number }>();
  if (row && row.count > 0) return false;
  await seedContent(env);
  return true;
}
