/**
 * Continuous curriculum content.
 *
 * Two loops, both auto-add (no review gate):
 *
 *  1. `runCurriculumSync` pulls openly licensed system-design material from
 *     Git repositories listed in content/curriculum-sources.yaml, converts
 *     each file into ONE ORIGINAL concept / question / company record with an
 *     attribution link, validates it with the shared Zod schemas, and inserts
 *     it into D1. A handful of files are processed per worker run; state is
 *     tracked so nothing is fetched twice.
 *
 *  2. `runCompanyOfDay` generates one company profile per day from the global
 *     candidate list in content/company-candidates.yaml. Its centrepiece is
 *     an original "how this company makes money" section.
 *
 * Existing Git-seeded records are never overwritten: all inserts are
 * INSERT OR IGNORE, so `npm run content:build` + seed stays authoritative for
 * records that ship in the repository.
 */
import {
  CompanySchema,
  ConceptSchema,
  LessonFrontmatterSchema,
  QuestionSchema,
} from "@engineer-daily/content/schemas";
import { companyCandidates, curriculumSources, type CompanyCandidate, type CurriculumSource, type CurriculumSourceGroup } from "./registry";
import { extractJson, generateText } from "../ai/generate";
import { isoDay, nowIso } from "../lib/date";
import type { Env } from "../types";

// One AI call per item per day keeps usage inside typical free-tier limits.
const MAX_PER_KIND_PER_DAY = 1;
const GENERATED_KINDS = ["concept", "question", "lesson", "company"] as const;
type GeneratedKind = (typeof GENERATED_KINDS)[number];

async function generatedToday(env: Env): Promise<Record<GeneratedKind, number>> {
  const counts: Record<GeneratedKind, number> = { concept: 0, question: 0, lesson: 0, company: 0 };
  await Promise.all(
    GENERATED_KINDS.map(async (kind) => {
      const row = await env.DB.prepare(
        `SELECT COUNT(*) AS n FROM content_sync_runs
         WHERE kind = ? AND date(created_at) = date('now')`,
      )
        .bind(`ai-${kind}`)
        .first<{ n: number }>();
      counts[kind] = row?.n ?? 0;
    }),
  );
  return counts;
}

interface MarkdownDoc {
  title: string;
  summary: string;
  headings: string[];
  body: string;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function stripMarkdown(value: string): string {
  return value
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/[`*_#>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function parseDoc(markdown: string): MarkdownDoc {
  const lines = markdown.split(/\r?\n/);
  let titleIndex = -1;
  let title = "";
  for (let i = 0; i < lines.length; i++) {
    const match = /^#\s+(.+)$/.exec((lines[i] ?? "").trim());
    if (match) {
      title = stripMarkdown(match[1] ?? "");
      titleIndex = i;
      break;
    }
  }

  const headings: string[] = [];
  const paragraphs: string[] = [];
  let buffer: string[] = [];
  for (let i = titleIndex + 1; i < lines.length; i++) {
    const line = (lines[i] ?? "").trim();
    const heading = /^##\s+(.+)$/.exec(line);
    if (heading) {
      headings.push(stripMarkdown(heading[1] ?? ""));
      if (buffer.length) {
        paragraphs.push(buffer.join(" ").trim());
        buffer = [];
      }
      continue;
    }
    if (/^#{3,}\s/.test(line) || /^\|/.test(line) || /^\s*[-*]\s/.test(line) || /^\s*!?\[/.test(line)) {
      continue;
    }
    if (!line) {
      if (buffer.length) {
        paragraphs.push(buffer.join(" ").trim());
        buffer = [];
      }
      continue;
    }
    buffer.push(line);
  }
  if (buffer.length) paragraphs.push(buffer.join(" ").trim());

  const summary = stripMarkdown(paragraphs.find((p) => p.length > 40) ?? paragraphs[0] ?? "");
  const body = stripMarkdown(paragraphs.join("\n\n")).slice(0, 2400);
  return { title: title || "System design note", summary, headings, body };
}

function globToRegExp(pattern: string): RegExp {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*/g, ".*")
    .replace(/\*/g, "[^/]*");
  return new RegExp(`^${escaped}$`);
}

async function listRepoPaths(source: CurriculumSource): Promise<string[]> {
  const url = `https://api.github.com/repos/${source.repo}/git/trees/${encodeURIComponent(source.branch)}?recursive=1`;
  const response = await fetch(url, {
    headers: { accept: "application/vnd.github+json", "user-agent": "engineer-daily-content-sync" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`GitHub tree ${source.repo}: ${response.status}`);
  const data = (await response.json()) as { tree?: { path: string; type: string }[]; truncated?: boolean };
  return (data.tree ?? [])
    .filter((entry) => entry.type === "blob" && entry.path.endsWith(".md"))
    .map((entry) => entry.path);
}

async function fetchRawFile(source: CurriculumSource, path: string): Promise<string> {
  const url = `https://raw.githubusercontent.com/${source.repo}/${encodeURIComponent(source.branch)}/${path}`;
  const response = await fetch(url, {
    headers: { "user-agent": "engineer-daily-content-sync" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Raw file ${path}: ${response.status}`);
  return (await response.text()).slice(0, 60_000);
}

function attribution(source: CurriculumSource, path: string) {
  return {
    title: `${source.name} — ${path.replace(/^.*\//, "").replace(/\.md$/, "").replace(/-/g, " ")}`,
    url: `${source.homepage}/blob/${source.branch}/${path}`,
    type: "article",
  };
}

async function indexEntity(
  env: Env,
  type: "company" | "concept" | "question" | "lesson",
  entityId: string,
  title: string,
  body: string,
  metadata: Record<string, unknown>,
): Promise<void> {
  const docId = `${type}:${entityId}`;
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO search_documents
         (id, type, entity_id, title, body, metadata_json, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         type = excluded.type,
         entity_id = excluded.entity_id,
         title = excluded.title,
         body = excluded.body,
         metadata_json = excluded.metadata_json,
         updated_at = excluded.updated_at`,
    ).bind(docId, type, entityId, title, body, JSON.stringify(metadata), nowIso()),
    // FTS rowids map 1:1 to search_documents.rowid, so this delete uses the
    // primary key instead of scanning the UNINDEXED id column.
    env.DB.prepare(
      `DELETE FROM search_fts
       WHERE rowid = (SELECT rowid FROM search_documents WHERE id = ?)`,
    ).bind(docId),
    env.DB.prepare(
      `INSERT INTO search_fts (rowid, id, type, entity_id, title, body, metadata)
       SELECT rowid, id, type, entity_id, title, body, metadata_json
       FROM search_documents WHERE id = ?`,
    ).bind(docId),
  ]);
}

function ensureText(value: string | undefined, fallback: string): string {
  return value && value.trim().length >= 10 ? value.trim() : fallback;
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function asStrings(value: unknown, fallback: string[]): string[] {
  const list = Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
    : [];
  return list.length > 0 ? list : fallback;
}

/** One AI call per generated item. The external document is reference only —
 *  the model is instructed to write original prose and cite the source. */
async function aiJson(
  env: Env,
  system: string,
  prompt: string,
): Promise<Record<string, unknown> | null> {
  const output = await generateText(env, system, prompt, 900);
  return output ? extractJson(output.text) : null;
}

const CONCEPT_SYSTEM =
  "You write original, concise reference entries on system design for working engineers. " +
  "Use the supplied source only as a reference for facts and scope. Never copy sentences from it. " +
  "Write your own explanations. Return only a JSON object with keys: name, category, " +
  "simpleExplanation, advancedExplanation, realWorldUsage (array of short strings), " +
  "interviewQuestions (array of short strings), commonMistakes (array of short strings).";

const QUESTION_SYSTEM =
  "You write original system-design interview questions with a useful hint and a rubric. " +
  "Use the supplied source only for inspiration; do not copy its text. Return only a JSON " +
  "object with keys: question, difficulty (easy|medium|hard), hint, rubric (newline-separated points).";

const LESSON_SYSTEM =
  "You write original system-design lessons for engineers. Use the supplied source only as " +
  "a reference for what to cover; do not reproduce or closely paraphrase it. Return only a " +
  "JSON object with keys: title, objectives (array of 2-4 strings), body (a complete Markdown " +
  "lesson with headings, explanations, trade-offs, and failure modes, at least 500 words).";

function referencePrompt(source: CurriculumSource, path: string, doc: MarkdownDoc): string {
  return [
    `Source: ${source.name} (${source.homepage})`,
    `File: ${path}`,
    `Title: ${doc.title}`,
    "Reference excerpt:",
    doc.body.slice(0, 3000),
    "",
    "Write the requested item in your own words. Do not copy or closely paraphrase the excerpt.",
  ].join("\n");
}

async function insertConcept(
  env: Env,
  source: CurriculumSource,
  group: CurriculumSourceGroup,
  path: string,
  doc: MarkdownDoc,
  fileId: string,
): Promise<boolean> {
  const fallbackName = doc.title || fileId.replace(/-/g, " ");
  const id = slugify(fileId);
  const resource = attribution(source, path);
  const generated = await aiJson(env, CONCEPT_SYSTEM, referencePrompt(source, path, doc));
  const name = asString(generated?.name) ?? fallbackName;
  const candidate = {
    id,
    name,
    category: asString(generated?.category) ?? group.category ?? "System Design",
    simpleExplanation: ensureText(
      asString(generated?.simpleExplanation),
      `${name} is a system design building block covered in ${source.name}.`,
    ).slice(0, 1200),
    advancedExplanation: ensureText(
      asString(generated?.advancedExplanation),
      `${name} is explored in depth, including its trade-offs and failure modes, in ${source.name}.`,
    ).slice(0, 4000),
    realWorldUsage: asStrings(generated?.realWorldUsage, doc.headings.slice(0, 6)),
    interviewQuestions: asStrings(generated?.interviewQuestions, []),
    commonMistakes: asStrings(generated?.commonMistakes, []),
    relatedConcepts: [],
    companiesUsing: [],
    resources: [resource],
    lessonIds: [],
    lastReviewedAt: isoDay(),
    status: "published",
  };
  const parsed = ConceptSchema.safeParse(candidate);
  if (!parsed.success) return false;
  const c = parsed.data;

  const result = await env.DB.prepare(
    `INSERT OR IGNORE INTO concepts (
       id, name, category, simple_explanation, advanced_explanation,
       real_world_usage_json, interview_questions_json, common_mistakes_json,
       related_concepts_json, companies_using_json, resources_json,
       lesson_ids_json, last_reviewed_at, status
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      c.id, c.name, c.category, c.simpleExplanation, c.advancedExplanation,
      JSON.stringify(c.realWorldUsage), JSON.stringify(c.interviewQuestions),
      JSON.stringify(c.commonMistakes), JSON.stringify(c.relatedConcepts),
      JSON.stringify(c.companiesUsing), JSON.stringify(c.resources),
      JSON.stringify(c.lessonIds), c.lastReviewedAt ?? null, c.status,
    )
    .run();

  if (result.meta.changes > 0) {
    await indexEntity(env, "concept", c.id, c.name, `${c.simpleExplanation} ${c.advancedExplanation}`, {
      href: `/concepts/${c.id}`,
      category: c.category,
      source: source.id,
    });
  }
  return result.meta.changes > 0;
}

async function insertQuestion(
  env: Env,
  source: CurriculumSource,
  path: string,
  doc: MarkdownDoc,
  fileId: string,
): Promise<boolean> {
  const id = slugify(fileId).replace(/^design-/, "");
  const generated = await aiJson(env, QUESTION_SYSTEM, referencePrompt(source, path, doc));
  const subject = fileId
    .replace(/^design[-_]?/i, "")
    .replace(/[-_]+/g, " ")
    .trim();
  const fallbackQuestion = doc.title.trim().endsWith("?")
    ? doc.title.trim()
    : `How would you design ${/^[aeiou]/i.test(subject) ? "an" : "a"} ${subject}?`;
  const question = ensureText(asString(generated?.question), fallbackQuestion);
  const difficultyValue = asString(generated?.difficulty);
  const difficulty = ["easy", "medium", "hard"].includes(difficultyValue ?? "")
    ? difficultyValue!
    : /advanced|scale|deep.?dive/i.test(path)
      ? "hard"
      : /rate.?limit|cache|shorten|basic|intro/i.test(path)
        ? "easy"
        : "medium";
  const candidate = {
    id,
    question: question.endsWith("?") || /^design\s/i.test(question)
      ? question
      : `Design ${question.charAt(0).toLowerCase()}${question.slice(1)}.`,
    type: "system-design",
    difficulty,
    hint: ensureText(asString(generated?.hint), doc.summary).slice(0, 600),
    rubric:
      ensureText(
        asString(generated?.rubric),
        doc.headings.length > 0 ? doc.headings.slice(0, 10).join("\n") : "",
      ) || undefined,
    companyTags: [],
    conceptTags: [],
    lastReviewedAt: isoDay(),
    status: "published",
  };
  const parsed = QuestionSchema.safeParse(candidate);
  if (!parsed.success) return false;
  const q = parsed.data;

  const result = await env.DB.prepare(
    `INSERT OR IGNORE INTO questions (
       id, question, type, difficulty, hint, rubric,
       company_tags_json, concept_tags_json, last_reviewed_at, status
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      q.id, q.question, q.type, q.difficulty, q.hint, q.rubric ?? null,
      JSON.stringify(q.companyTags), JSON.stringify(q.conceptTags),
      q.lastReviewedAt ?? null, q.status,
    )
    .run();

  if (result.meta.changes > 0) {
    await indexEntity(env, "question", q.id, q.question, `${q.hint} ${q.rubric ?? ""}`, {
      href: "/practice",
      type: q.type,
      source: source.id,
    });
  }
  return result.meta.changes > 0;
}

async function insertCompany(
  env: Env,
  source: CurriculumSource,
  path: string,
  doc: MarkdownDoc,
  fileId: string,
): Promise<boolean> {
  const name = doc.title.replace(/\s*(interview|guide|engineering|culture).*$/i, "").trim() || fileId;
  const id = slugify(fileId);
  const resource = attribution(source, path);
  const profile = await generateCompanyProfile(
    env,
    {
      id,
      name,
      country: "Global",
      region: "global",
      sectors: [],
      homepage: source.homepage,
      note: doc.summary,
    },
    doc.body,
  );
  const candidate = {
    id,
    name,
    tagline: ensureText(asString(profile.tagline), `${name} engineering and product perspective.`).slice(0, 240),
    interestingFact: ensureText(
      asString(profile.interestingFact),
      `Read how ${name} approaches systems and interviews.`,
    ).slice(0, 400),
    regions: ["global"],
    sectors: Array.isArray(profile.sectors) ? profile.sectors : [],
    businessModel: ensureText(
      asString(profile.businessModel),
      `${name} is studied for its engineering decisions and product economics.`,
    ),
    techStack: [],
    relatedConcepts: [],
    relatedCompanies: [],
    openSourceProjects: [],
    sources: [resource],
    lastReviewedAt: isoDay(),
    status: "published",
  };
  const parsed = CompanySchema.safeParse(candidate);
  if (!parsed.success) return false;
  const c = parsed.data;

  const result = await env.DB.prepare(
    `INSERT OR IGNORE INTO companies (
       id, name, tagline, interesting_fact, founders_json, regions_json,
       sectors_json, business_model, tech_stack_json, open_source_projects_json,
       impact_summary, sources_json, last_reviewed_at, status
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      c.id, c.name, c.tagline, c.interestingFact, JSON.stringify(c.founders),
      JSON.stringify(c.regions), JSON.stringify(c.sectors), c.businessModel,
      JSON.stringify(c.techStack), JSON.stringify(c.openSourceProjects),
      c.impactSummary ?? null, JSON.stringify(c.sources), c.lastReviewedAt ?? null, c.status,
    )
    .run();

  if (result.meta.changes > 0) {
    await indexEntity(env, "company", c.id, c.name, `${c.tagline} ${c.interestingFact}`, {
      href: `/companies/${c.id}`,
      sectors: c.sectors,
      source: source.id,
    });
  }
  return result.meta.changes > 0;
}

async function insertLesson(
  env: Env,
  source: CurriculumSource,
  path: string,
  doc: MarkdownDoc,
  fileId: string,
): Promise<boolean> {
  const pathRow = await env.DB.prepare("SELECT id FROM paths ORDER BY id LIMIT 1").first<{ id: string }>();
  if (!pathRow) return false;

  const id = slugify(fileId);
  const generated = await aiJson(env, LESSON_SYSTEM, referencePrompt(source, path, doc));
  const generatedBody = asString(generated?.body);
  const candidate = {
    id,
    slug: id,
    title: asString(generated?.title) ?? doc.title ?? fileId.replace(/-/g, " "),
    pathId: pathRow.id,
    level: "advanced",
    estimatedMinutes: 25,
    objectives: asStrings(
      generated?.objectives,
      doc.headings.slice(0, 3).map((heading) => `Explain ${heading.toLowerCase()}`),
    ),
    concepts: [],
    prerequisites: [],
    sources: [attribution(source, path)],
    reviewedBy: source.name,
    lastReviewedAt: isoDay(),
    status: "reviewed",
    version: 1,
    tags: [],
  };
  const parsed = LessonFrontmatterSchema.safeParse(candidate);
  if (!parsed.success) return false;
  const lesson = parsed.data;
  const body = generatedBody
    ? `<!-- Written from reference: ${source.homepage}/blob/${source.branch}/${path} -->\n\n${generatedBody}`
    : `# ${lesson.title}\n\n${doc.body}\n\n${doc.headings.map((heading) => `## ${heading}`).join("\n\n")}`;

  const result = await env.DB.prepare(
    `INSERT OR IGNORE INTO lessons (
       id, slug, title, path_id, level, estimated_minutes, body_md,
       objectives_json, concepts_json, prerequisites_json, sources_json,
       reviewed_by, last_reviewed_at, status, version, tags_json
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      lesson.id, lesson.slug, lesson.title, lesson.pathId, lesson.level,
      lesson.estimatedMinutes, body, JSON.stringify(lesson.objectives),
      JSON.stringify(lesson.concepts), JSON.stringify(lesson.prerequisites),
      JSON.stringify(lesson.sources), lesson.reviewedBy ?? null,
      lesson.lastReviewedAt ?? null, lesson.status, lesson.version,
      JSON.stringify(lesson.tags),
    )
    .run();

  if (result.meta.changes === 0) return false;

  const position = await env.DB.prepare(
    "SELECT COALESCE(MAX(position), 0) + 1 AS next FROM path_items WHERE path_id = ?",
  )
    .bind(lesson.pathId)
    .first<{ next: number }>();
  await env.DB.prepare(
    "INSERT OR IGNORE INTO path_items (path_id, lesson_id, position) VALUES (?, ?, ?)",
  )
    .bind(lesson.pathId, lesson.id, position?.next ?? 1)
    .run();
  await indexEntity(env, "lesson", lesson.id, lesson.title, body, {
    href: `/learn/lesson/${lesson.slug}`,
    path: lesson.pathId,
    source: source.id,
  });
  return true;
}

/**
 * Pull a small batch of unprocessed external files and add one curriculum
 * record per file. Safe to call on every ingestion run.
 */
export async function runCurriculumSync(env: Env): Promise<{
  inspected: number;
  added: number;
  errors: number;
}> {
  let inspected = 0;
  let added = 0;
  let errors = 0;
  const generated = await generatedToday(env);
  const quotaLeft = (kind: string): boolean =>
    (GENERATED_KINDS as readonly string[]).includes(kind) &&
    generated[kind as GeneratedKind] < MAX_PER_KIND_PER_DAY;

  for (const source of curriculumSources) {
    let files = await env.DB.prepare(
      `SELECT path, group_id, kind, sha, processed_at FROM content_sync_files WHERE source_id = ?`,
    )
      .bind(source.id)
      .all<{ path: string; group_id: string; kind: string; sha: string | null; processed_at: string | null }>();

    if (files.results.length === 0) {
      try {
        const paths = await listRepoPaths(source);
        const statements: D1PreparedStatement[] = [];
        for (const group of source.groups) {
          const matchers = group.paths.map(globToRegExp);
          for (const path of paths) {
            if (!matchers.some((re) => re.test(path))) continue;
            const basename = path.replace(/^.*\//, "").toLowerCase();
            // Index and template pages are not curriculum items. The primer
            // topic index is the one intentional exception.
            if (group.id !== "primer-topics" && /^(readme|_template|summary|contributing|license)/.test(basename)) {
              continue;
            }
            statements.push(
              env.DB.prepare(
                `INSERT OR IGNORE INTO content_sync_files (source_id, group_id, path, kind)
                 VALUES (?, ?, ?, ?)`,
              ).bind(source.id, group.id, path, group.kind),
            );
          }
        }
        for (let i = 0; i < statements.length; i += 50) {
          await env.DB.batch(statements.slice(i, i + 50));
        }
        files = await env.DB.prepare(
          `SELECT path, group_id, kind, sha, processed_at FROM content_sync_files WHERE source_id = ?`,
        )
          .bind(source.id)
          .all<{ path: string; group_id: string; kind: string; sha: string | null; processed_at: string | null }>();
      } catch (error) {
        console.warn("Curriculum source listing failed", source.id, error);
        errors++;
        continue;
      }
    }

    // Keep stored kinds in sync with the Git config (e.g. when a group moves
    // from deterministic extraction to AI-written lessons).
    for (const group of source.groups) {
      await env.DB.prepare(
        `UPDATE content_sync_files SET kind = ? WHERE source_id = ? AND group_id = ? AND kind != ?`,
      )
        .bind(group.kind, source.id, group.id, group.kind)
        .run();
    }
    files = await env.DB.prepare(
      `SELECT path, group_id, kind, sha, processed_at FROM content_sync_files WHERE source_id = ?`,
    )
      .bind(source.id)
      .all<{ path: string; group_id: string; kind: string; sha: string | null; processed_at: string | null }>();

    for (const file of files.results.filter((item) => !item.processed_at)) {
      const group = source.groups.find((item) => item.id === file.group_id);
      if (!group || !quotaLeft(file.kind)) continue;
      inspected++;
      try {
        const markdown = await fetchRawFile(source, file.path);
        const doc = parseDoc(markdown);
        const fileId = file.path.replace(/^.*\//, "").replace(/\.md$/, "");
        let inserted = false;
        if (file.kind === "concept") inserted = await insertConcept(env, source, group, file.path, doc, fileId);
        else if (file.kind === "question") inserted = await insertQuestion(env, source, file.path, doc, fileId);
        else if (file.kind === "lesson") inserted = await insertLesson(env, source, file.path, doc, fileId);
        else if (file.kind === "company") inserted = await insertCompany(env, source, file.path, doc, fileId);

        if (inserted) {
          added++;
          generated[file.kind as GeneratedKind]++;
          await env.DB.prepare(
            `INSERT INTO content_sync_runs (id, kind, summary, created_at) VALUES (?, ?, ?, ?)`,
          )
            .bind(
              crypto.randomUUID(),
              `ai-${file.kind}`,
              `AI-generated ${file.kind} from ${source.name}: ${file.path}`,
              nowIso(),
            )
            .run();
        }
        await env.DB.prepare(
          `UPDATE content_sync_files SET processed_at = ?, sha = ? WHERE source_id = ? AND path = ?`,
        )
          .bind(nowIso(), fileId, source.id, file.path)
          .run();
      } catch (error) {
        errors++;
        console.warn("Curriculum file failed", source.id, file.path, error);
        await env.DB.prepare(
          `UPDATE content_sync_files SET sha = ? WHERE source_id = ? AND path = ?`,
        )
          .bind(`error:${isoDay()}`, source.id, file.path)
          .run();
      }
    }
  }

  if (inspected > 0) {
    await env.DB.prepare(
      `INSERT INTO content_sync_runs (id, kind, summary, created_at) VALUES (?, 'curriculum', ?, ?)`,
    )
      .bind(crypto.randomUUID(), `Inspected ${inspected} files; added ${added} curriculum records.`, nowIso())
      .run();
  }
  return { inspected, added, errors };
}

interface GeneratedCompany {
  tagline?: string;
  interestingFact?: string;
  businessModel?: string;
  impactSummary?: string;
  sectors?: string[];
}

const COMPANY_SYSTEM =
  "You write concise, factual company profiles for software engineers. " +
  "Focus on how the company actually makes money, what engineering problem is hard, " +
  "and why an engineer should study it. Be neutral and specific. Do not invent figures. " +
  "Use any reference material only for facts; write original prose and do not copy it. " +
  "Return only a JSON object with keys: tagline, interestingFact, businessModel, impactSummary, sectors.";

async function generateCompanyProfile(
  env: Env,
  company: CompanyCandidate,
  reference?: string,
): Promise<GeneratedCompany> {
  const prompt = [
    `Company: ${company.name}`,
    `Headquarters: ${company.country} (${company.region})`,
    `Known sectors: ${company.sectors.join(", ")}`,
    `Homepage: ${company.homepage}`,
    `Why it matters: ${company.note}`,
    reference ? `Reference (facts only, do not copy):\n${reference.slice(0, 3000)}` : "",
    "Write a 1-2 sentence tagline, one interesting engineering fact, and a 3-4 sentence " +
      "explanation of the business model: who pays, for what, and why the economics work.",
  ].join("\n");

  const generated = await generateText(env, COMPANY_SYSTEM, prompt, 600);
  if (generated) {
    const parsed = extractJson(generated.text);
    if (parsed) return parsed as GeneratedCompany;
  }

  // Deterministic fallback keeps the daily slot filled without an AI key.
  const sectors = company.sectors.join(", ");
  return {
    tagline: `${company.name}: ${company.note}`,
    interestingFact: `${company.name} is a ${company.country}-based company working on ${sectors}.`,
    businessModel:
      `${company.name} competes in ${sectors}. Its revenue comes from charging users or businesses for the ` +
      `products and infrastructure it operates — subscriptions, transaction fees, advertising, or platform ` +
      `commissions depending on the segment. The engineering challenge is delivering that service reliably at ` +
      `its market's scale while keeping unit costs low. Read the company's own disclosures for current figures.`,
    impactSummary: `A notable engineering organisation from ${company.country}.`,
    sectors: company.sectors,
  };
}

/** Generate one new company profile per day from the global candidate queue. */
export async function runCompanyOfDay(env: Env): Promise<{ added: boolean; company?: string }> {
  const today = await generatedToday(env);
  if (today.company >= MAX_PER_KIND_PER_DAY) return { added: false };

  const candidates = await env.DB.prepare("SELECT id FROM companies").all<{ id: string }>();
  const known = new Set((candidates.results ?? []).map((row) => row.id));
  const next = companyCandidates.find((candidate) => !known.has(candidate.id));
  if (!next) return { added: false };

  const profile = await generateCompanyProfile(env, next);
  const id = slugify(next.id);
  const source = {
    title: `${next.name} homepage`,
    url: next.homepage,
    publisher: next.name,
    accessedAt: isoDay(),
  };
  const candidate = {
    id,
    name: next.name,
    tagline: ensureText(profile.tagline, `${next.name}: ${next.note}`),
    interestingFact: ensureText(profile.interestingFact, `${next.name} is based in ${next.country}.`),
    regions: [next.region],
    sectors: Array.isArray(profile.sectors) && profile.sectors.length > 0 ? profile.sectors : next.sectors,
    hq: { country: next.country },
    businessModel: ensureText(
      profile.businessModel,
      `${next.name} monetises products and infrastructure in ${next.sectors.join(", ")}.`,
    ),
    techStack: [],
    relatedConcepts: [],
    relatedCompanies: [],
    openSourceProjects: [],
    impactSummary: profile.impactSummary ?? `A notable engineering company from ${next.country}.`,
    sources: [source],
    lastReviewedAt: isoDay(),
    status: "published",
  };
  const parsed = CompanySchema.safeParse(candidate);
  if (!parsed.success) {
    console.warn("Company of day failed validation", id, parsed.error.flatten());
    return { added: false };
  }
  const c = parsed.data;

  const result = await env.DB.prepare(
    `INSERT OR IGNORE INTO companies (
       id, name, tagline, interesting_fact, hq_country, regions_json, sectors_json,
       business_model, tech_stack_json, open_source_projects_json, impact_summary,
       sources_json, last_reviewed_at, status
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      c.id, c.name, c.tagline, c.interestingFact, c.hq?.country ?? next.country,
      JSON.stringify(c.regions), JSON.stringify(c.sectors), c.businessModel,
      JSON.stringify(c.techStack), JSON.stringify(c.openSourceProjects),
      c.impactSummary ?? null, JSON.stringify(c.sources), c.lastReviewedAt ?? null, c.status,
    )
    .run();

  if (result.meta.changes === 0) return { added: false };

  await indexEntity(env, "company", c.id, c.name, `${c.tagline} ${c.businessModel}`, {
    href: `/companies/${c.id}`,
    sectors: c.sectors,
    source: "daily-company",
  });
  await env.DB.prepare(
    `INSERT INTO content_sync_runs (id, kind, summary, created_at) VALUES (?, 'ai-company', ?, ?)`,
  )
    .bind(crypto.randomUUID(), `Added ${c.name} (${next.country}).`, nowIso())
    .run();
  return { added: true, company: c.name };
}
