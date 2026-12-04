import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import matter from "gray-matter";
import { parse as parseYaml } from "yaml";
import { z } from "zod";
import {
  CompanySchema,
  ConceptSchema,
  LessonFrontmatterSchema,
  PathSchema,
  QuestionSchema,
  SourceSchema,
  type Company,
  type Concept,
  type ContentBundle,
  type Lesson,
  type Path,
  type Question,
  type Source,
} from "./schemas";

export const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));
export const CONTENT_ROOT = join(REPO_ROOT, "content");

export interface ContentIssue {
  file: string;
  path: string;
  message: string;
  severity: "error" | "warning";
}

export function hasErrors(issues: ContentIssue[]): boolean {
  return issues.some((issue) => issue.severity === "error");
}

function formatZodError(error: z.ZodError, file: string): ContentIssue[] {
  return error.issues.map((issue) => ({
    file: relative(REPO_ROOT, file).replaceAll("\\", "/"),
    path: issue.path.join(".") || "(root)",
    message: issue.message,
    severity: "error" as const,
  }));
}

function listFiles(dir: string, extensions: string[]): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      out.push(...listFiles(full, extensions));
    } else if (extensions.some((ext) => entry.endsWith(ext))) {
      out.push(full);
    }
  }
  return out.sort();
}

function readJsonOrYaml(file: string): unknown {
  const raw = readFileSync(file, "utf8");
  if (file.endsWith(".json")) return JSON.parse(raw);
  return parseYaml(raw);
}

function parseCollection<T>(
  files: string[],
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
  issues: ContentIssue[],
): T[] {
  const items: T[] = [];
  for (const file of files) {
    try {
      const data = readJsonOrYaml(file);
      const result = schema.safeParse(data);
      if (!result.success) {
        issues.push(...formatZodError(result.error, file));
        continue;
      }
      items.push(result.data);
    } catch (error) {
      issues.push({
        file: relative(REPO_ROOT, file).replaceAll("\\", "/"),
        path: "(file)",
        message: error instanceof Error ? error.message : String(error),
        severity: "error",
      });
    }
  }
  return items;
}

/**
 * Load sources from every YAML/JSON file under `content/sources/`.
 * Each file may contain either a single source or an array of sources.
 */
export function loadSources(issues: ContentIssue[] = []): Source[] {
  const dir = join(CONTENT_ROOT, "sources");
  const files = listFiles(dir, [".yaml", ".yml", ".json"]);
  const sources: Source[] = [];

  for (const file of files) {
    try {
      const data = readJsonOrYaml(file);
      const candidates = Array.isArray(data) ? data : [data];
      for (const candidate of candidates) {
        const result = SourceSchema.safeParse(candidate);
        if (!result.success) {
          issues.push(...formatZodError(result.error, file));
          continue;
        }
        sources.push(result.data);
      }
    } catch (error) {
      issues.push({
        file: relative(REPO_ROOT, file).replaceAll("\\", "/"),
        path: "(file)",
        message: error instanceof Error ? error.message : String(error),
        severity: "error",
      });
    }
  }

  return dedupeById(sources, issues, "source");
}

function loadJsonCollection<T>(
  name: string,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
  issues: ContentIssue[],
): T[] {
  const dir = join(CONTENT_ROOT, name);
  if (existsSync(dir) && statSync(dir).isDirectory()) {
    return parseCollection(listFiles(dir, [".yaml", ".yml", ".json"]), schema, issues);
  }
  const file = join(CONTENT_ROOT, `${name}.json`);
  if (!existsSync(file)) return [];
  try {
    const data = readJsonOrYaml(file);
    const candidates = Array.isArray(data) ? data : [data];
    const out: T[] = [];
    for (const candidate of candidates) {
      const result = schema.safeParse(candidate);
      if (!result.success) {
        issues.push(...formatZodError(result.error, file));
        continue;
      }
      out.push(result.data);
    }
    return out;
  } catch (error) {
    issues.push({
      file: relative(REPO_ROOT, file).replaceAll("\\", "/"),
      path: "(file)",
      message: error instanceof Error ? error.message : String(error),
      severity: "error",
    });
    return [];
  }
}

export function loadCompanies(issues: ContentIssue[] = []): Company[] {
  return dedupeById(loadJsonCollection("companies", CompanySchema, issues), issues, "company");
}

export function loadConcepts(issues: ContentIssue[] = []): Concept[] {
  return dedupeById(loadJsonCollection("concepts", ConceptSchema, issues), issues, "concept");
}

export function loadQuestions(issues: ContentIssue[] = []): Question[] {
  return dedupeById(loadJsonCollection("questions", QuestionSchema, issues), issues, "question");
}

export function loadLessons(issues: ContentIssue[] = []): Lesson[] {
  const dir = join(CONTENT_ROOT, "lessons");
  const files = listFiles(dir, [".md", ".mdx"]);
  const lessons: Lesson[] = [];

  for (const file of files) {
    try {
      const raw = readFileSync(file, "utf8");
      const parsed = matter(raw);
      const result = LessonFrontmatterSchema.safeParse(parsed.data);
      if (!result.success) {
        issues.push(...formatZodError(result.error, file));
        continue;
      }
      lessons.push({
        ...result.data,
        body: parsed.content.trim(),
        file: relative(REPO_ROOT, file).replaceAll("\\", "/"),
      });
    } catch (error) {
      issues.push({
        file: relative(REPO_ROOT, file).replaceAll("\\", "/"),
        path: "(file)",
        message: error instanceof Error ? error.message : String(error),
        severity: "error",
      });
    }
  }

  return dedupeById(lessons, issues, "lesson");
}

export function loadPaths(issues: ContentIssue[] = []): Path[] {
  const dir = join(CONTENT_ROOT, "paths");
  return dedupeById(
    parseCollection(listFiles(dir, [".yaml", ".yml", ".json"]), PathSchema, issues),
    issues,
    "path",
  );
}

function dedupeById<T extends { id: string }>(
  items: T[],
  issues: ContentIssue[],
  kind: string,
): T[] {
  const seen = new Map<string, T>();
  for (const item of items) {
    if (seen.has(item.id)) {
      issues.push({
        file: `content/${kind}s`,
        path: item.id,
        message: `duplicate ${kind} id "${item.id}"`,
        severity: "error",
      });
      continue;
    }
    seen.set(item.id, item);
  }
  return [...seen.values()];
}

/**
 * Cross-file reference checks that a single schema cannot express.
 *
 * Broken lesson/path/concept links are errors. Broken "related" links are
 * warnings so legacy content can be cleaned up incrementally without blocking
 * a deploy.
 */
export function validateReferences(bundle: ContentBundle): ContentIssue[] {
  const issues: ContentIssue[] = [];
  const conceptIds = new Set(bundle.concepts.map((c) => c.id));
  const lessonIds = new Set(bundle.lessons.map((l) => l.id));
  const pathIds = new Set(bundle.paths.map((p) => p.id));
  const companyIds = new Set(bundle.companies.map((c) => c.id));

  const check = (
    file: string,
    path: string,
    id: string,
    allowed: Set<string>,
    label: string,
    severity: "error" | "warning" = "error",
  ) => {
    if (!allowed.has(id)) {
      issues.push({
        file,
        path,
        message: `unknown ${label} "${id}"`,
        severity,
      });
    }
  };

  for (const lesson of bundle.lessons) {
    check(lesson.file, "pathId", lesson.pathId, pathIds, "path");
    for (const concept of lesson.concepts) {
      check(lesson.file, "concepts", concept, conceptIds, "concept");
    }
    for (const prerequisite of lesson.prerequisites) {
      check(lesson.file, "prerequisites", prerequisite, lessonIds, "lesson");
    }
  }

  for (const path of bundle.paths) {
    for (const item of path.items) {
      check(`content/paths/${path.id}`, "items.lessonId", item.lessonId, lessonIds, "lesson");
    }
  }

  for (const concept of bundle.concepts) {
    for (const lessonId of concept.lessonIds) {
      check(`content/concepts/${concept.id}`, "lessonIds", lessonId, lessonIds, "lesson");
    }
    for (const related of concept.relatedConcepts) {
      check(
        `content/concepts/${concept.id}`,
        "relatedConcepts",
        related,
        conceptIds,
        "concept",
        "warning",
      );
    }
  }

  for (const company of bundle.companies) {
    for (const related of company.relatedConcepts) {
      check(
        `content/companies/${company.id}`,
        "relatedConcepts",
        related,
        conceptIds,
        "concept",
        "warning",
      );
    }
    for (const related of company.relatedCompanies) {
      check(
        `content/companies/${company.id}`,
        "relatedCompanies",
        related,
        companyIds,
        "company",
        "warning",
      );
    }
  }

  for (const source of bundle.sources) {
    if (source.companySlug) {
      check(
        `content/sources/${source.id}`,
        "companySlug",
        source.companySlug,
        companyIds,
        "company",
        "warning",
      );
    }
  }

  return issues;
}

export interface LoadResult {
  bundle: ContentBundle;
  issues: ContentIssue[];
}

export function loadContent(): LoadResult {
  const issues: ContentIssue[] = [];
  const bundle: ContentBundle = {
    sources: loadSources(issues),
    companies: loadCompanies(issues),
    concepts: loadConcepts(issues),
    questions: loadQuestions(issues),
    lessons: loadLessons(issues),
    paths: loadPaths(issues),
  };
  issues.push(...validateReferences(bundle));
  return { bundle, issues };
}
