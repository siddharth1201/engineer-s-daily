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

const counts = {
  sources: bundle.sources.length,
  companies: bundle.companies.length,
  concepts: bundle.concepts.length,
  questions: bundle.questions.length,
  lessons: bundle.lessons.length,
  paths: bundle.paths.length,
};

if (hasErrors(issues)) {
  printIssues("Errors", errors);
  printIssues("Warnings", warnings);
  console.error(`\nContent validation failed with ${errors.length} error(s).`);
  process.exit(1);
}

printIssues("Warnings", warnings);
console.log("\nContent is valid:");
for (const [key, value] of Object.entries(counts)) {
  console.log(`  ${key.padEnd(10)} ${value}`);
}
