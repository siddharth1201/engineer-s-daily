import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";
import { hasErrors, loadContent, type ContentIssue } from "./content";

function printIssues(label: string, issues: ContentIssue[]): void {
  if (issues.length === 0) return;
  console.error(`\n${label} (${issues.length}):`);
  for (const issue of issues) {
    console.error(`  ${issue.severity}  ${issue.file} → ${issue.path}: ${issue.message}`);
  }
}

const { bundle, issues } = loadContent();
const errors = issues.filter((issue) => issue.severity === "error");
const warnings = issues.filter((issue) => issue.severity === "warning");

if (hasErrors(issues)) {
  printIssues("Errors", errors);
  printIssues("Warnings", warnings);
  console.error(`\nContent build failed with ${errors.length} error(s).`);
  process.exit(1);
}

printIssues("Warnings", warnings);

const generatedDir = fileURLToPath(new URL("../generated", import.meta.url));
mkdirSync(generatedDir, { recursive: true });

function writeJson(name: string, data: unknown): void {
  writeFileSync(join(generatedDir, name), `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

// One file per concern so workers can import only what they need.
writeJson("sources.json", bundle.sources);
writeJson("companies.json", bundle.companies);
writeJson("concepts.json", bundle.concepts);
writeJson("questions.json", bundle.questions);
writeJson("lessons.json", bundle.lessons);
writeJson("paths.json", bundle.paths);

// External curriculum sources and the daily company queue are also Git-backed.
// They are plain YAML arrays and are bundled for the worker the same way.
const contentRoot = fileURLToPath(new URL("../../../content/", import.meta.url));
function loadYamlArray(name: string): Record<string, unknown>[] {
  const raw = readFileSync(join(contentRoot, name), "utf8");
  const parsed = parseYaml(raw) as unknown;
  if (!Array.isArray(parsed)) throw new Error(`${name} must be a YAML array`);
  return parsed as Record<string, unknown>[];
}

const curriculumSources = loadYamlArray("curriculum-sources.yaml");
const companyCandidates = loadYamlArray("company-candidates.yaml");
writeJson("curriculum-sources.json", curriculumSources);
writeJson("company-candidates.json", companyCandidates);

writeJson("content.json", {
  builtAt: new Date().toISOString(),
  ...bundle,
});

console.log(`Generated content artifacts in ${generatedDir}`);
console.log(
  `  sources=${bundle.sources.length} companies=${bundle.companies.length} ` +
    `concepts=${bundle.concepts.length} questions=${bundle.questions.length} ` +
    `lessons=${bundle.lessons.length} paths=${bundle.paths.length} ` +
    `curriculumSources=${curriculumSources.length} companyCandidates=${companyCandidates.length}`,
);
