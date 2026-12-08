/**
 * UI-facing helpers for Frontmatter migration (ISSUE-090-051).
 * Modal wiring can call these; no Obsidian dependency here for unit tests.
 */
export {
  previewFrontmatterMigration,
  applyFrontmatterMigration,
  type FrontmatterMigrationItem,
  type FrontmatterMigrationPreview,
  type ApplyFrontmatterMigrationInput,
  type MigrationAction,
} from "../../metadata/frontmatter-migration-preview";
