# 0009. An undo takes back only what the import did (schema 2)

- Status: accepted
- Date: 2026-12-24

## Context

An import stored what a part looked like before it. Undoing it put that back, also over later edits,
counts and imports.

## Decision

Schema 2 stores with each imported line what the import itself wrote (`import_batch_items.line_json`). An
undo works out what the part would be without that import and leaves alone what somebody else changed
since. The preview and the undo run the same code (`crates/inventory-core/src/import_undo.rs`). Imports
can be undone in any order; random sequences are compared with a replay
(`crates/inventory-core/tests/undo_random.rs`).

Projects have a number of boards. Bulk changes go through one command with one backup.

## Consequences

- The first start moves the database to schema 2 after a copy into `backups`. An older app refuses the
  database with a message; going back means restoring that copy.
- Parts that existed before an import stay with a count of 0 instead of being deleted by its undo.
