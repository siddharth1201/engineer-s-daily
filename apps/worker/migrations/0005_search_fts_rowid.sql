-- Rebuild the FTS index so every row uses search_documents.rowid.
--
-- Writers used to delete from search_fts by the UNINDEXED id column, which
-- scans the whole virtual table. Mapping FTS rowids to search_documents.rowid
-- makes replacement a primary-key delete. Existing FTS rows were inserted
-- without an explicit rowid, so align them once before the new write path runs.

DELETE FROM search_fts;

INSERT INTO search_fts (rowid, id, type, entity_id, title, body, metadata)
SELECT rowid, id, type, entity_id, title, body, metadata_json
FROM search_documents;
