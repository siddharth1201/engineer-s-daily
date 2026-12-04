-- Company ↔ concept relations.
-- Company content already carries `relatedConcepts`; this table lets profiles
-- link directly to the concept library instead of dropping the relation at seed.

CREATE TABLE IF NOT EXISTS company_concepts (
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  concept_id TEXT NOT NULL REFERENCES concepts(id) ON DELETE CASCADE,
  PRIMARY KEY (company_id, concept_id)
);

CREATE INDEX IF NOT EXISTS idx_company_concepts_concept
  ON company_concepts (concept_id);
