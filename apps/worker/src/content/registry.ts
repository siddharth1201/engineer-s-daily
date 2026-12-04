import sourcesJson from "../../../../packages/content/generated/sources.json";
import companiesJson from "../../../../packages/content/generated/companies.json";
import conceptsJson from "../../../../packages/content/generated/concepts.json";
import questionsJson from "../../../../packages/content/generated/questions.json";
import lessonsJson from "../../../../packages/content/generated/lessons.json";
import pathsJson from "../../../../packages/content/generated/paths.json";
import curriculumSourcesJson from "../../../../packages/content/generated/curriculum-sources.json";
import companyCandidatesJson from "../../../../packages/content/generated/company-candidates.json";

export interface SeedSource {
  id: string;
  name: string;
  homepage: string;
  feedUrl?: string;
  urlPattern?: string;
  adapter: string;
  tier: number;
  category: "ai" | "engineering";
  domains: string[];
  official: boolean;
  active: boolean;
  reputation: number;
  fetchIntervalMinutes: number;
  companySlug?: string;
  region: string;
  headers?: Record<string, string>;
}

export interface SeedCompany {
  id: string;
  name: string;
  logo?: string;
  tagline: string;
  interestingFact: string;
  founded?: number;
  founders: string[];
  hq?: { city?: string; country: string };
  regions: string[];
  sectors: string[];
  businessModel: string;
  techStack: string[];
  relatedConcepts: string[];
  relatedCompanies: string[];
  engineeringBlogUrl?: string;
  openSourceProjects: string[];
  impactSummary?: string;
  sources: unknown[];
  lastReviewedAt?: string;
  status: string;
}

export interface SeedConcept {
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
  resources: unknown[];
  lessonIds: string[];
  lastReviewedAt?: string;
  status: string;
}

export interface SeedQuestion {
  id: string;
  question: string;
  type: string;
  difficulty: string;
  hint: string;
  rubric?: string;
  companyTags: string[];
  conceptTags: string[];
  lastReviewedAt?: string;
  status: string;
}

export interface SeedLesson {
  id: string;
  slug: string;
  title: string;
  pathId: string;
  level: string;
  estimatedMinutes: number;
  body: string;
  objectives: string[];
  concepts: string[];
  prerequisites: string[];
  sources: unknown[];
  reviewedBy?: string;
  lastReviewedAt?: string;
  status: string;
  version: number;
  tags: string[];
}

export interface SeedPath {
  id: string;
  slug: string;
  title: string;
  audience: string;
  description: string;
  level: string;
  estimatedHours: number;
  items: { lessonId: string; position: number; optional: boolean }[];
  status: string;
  lastReviewedAt?: string;
}

export interface CurriculumSourceGroup {
  id: string;
  kind: "concept" | "question" | "company" | "lesson";
  category?: string;
  paths: string[];
  maxItemsPerRun?: number;
}

export interface CurriculumSource {
  id: string;
  name: string;
  repo: string;
  branch: string;
  license: string;
  licenseUrl: string;
  homepage: string;
  groups: CurriculumSourceGroup[];
}

export interface CompanyCandidate {
  id: string;
  name: string;
  country: string;
  region: string;
  sectors: string[];
  homepage: string;
  note: string;
}

export const curriculumSources = curriculumSourcesJson as CurriculumSource[];
export const companyCandidates = companyCandidatesJson as CompanyCandidate[];

export const seedSources = sourcesJson as SeedSource[];
export const seedCompanies = companiesJson as SeedCompany[];
export const seedConcepts = conceptsJson as SeedConcept[];
export const seedQuestions = questionsJson as SeedQuestion[];
export const seedLessons = lessonsJson as SeedLesson[];
export const seedPaths = pathsJson as SeedPath[];

export const contentCounts = {
  sources: seedSources.length,
  companies: seedCompanies.length,
  concepts: seedConcepts.length,
  questions: seedQuestions.length,
  lessons: seedLessons.length,
  paths: seedPaths.length,
};
