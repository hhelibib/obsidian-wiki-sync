# Changelog

## 0.9.0

### Aligned (strict doc path)

- Default Push/Pull use **SyncOrchestrator** (PathMapper, Identity, VersionGate, ConflictAnalyzer, BaseSnapshotStore, documentId lock) via `live-v2-sync`; `syncCoreMode: legacy` remains available.
- Pull path `wikiJs → Unified → Obsidian`; duplicated/invalid/unsupported metadata blocks do not overwrite local notes.
- Frontmatter migration Modal/command; mapping config store with migration snapshot rollback.
- Document center diagnostics receive markdown/basePresence context.
- Integration tests for orchestrator push/pull pipeline; live Bearer/case/move probe script: `npm run live:wiki-compat` (needs env `WIKI_JS_API_TOKEN`).


### Added

- Mapping config schema v2: multi-site / multi-mapping PathMapper, validator, and v1→v2 migration helpers.
- Mapping settings UI (schema v2): view/edit sites and mappings in plugin settings; save only when validation passes.
- Friendly metadata display layer (07 §6.4): generated from machine payload; Push emits it; Pull ignores display-only edits.
- Frontmatter classifier, MetadataCodec (`obsidian-wiki-sync-metadata` block), and plugin property fill/migration preview.
- UnifiedMarkdown transformers (Obsidian ↔ Wiki.js) with metadata round-trip.
- Obsidian wiki-link / embed / attachment syntax conversion for Wiki.js (`[[...]]`, `![[...]]`); unsupported forms kept with diagnostics.
- Document identity resolver, unified VersionGate, Base snapshot store, conflict analyzer, SyncOrchestrator.
- Document center diagnostics column: mapping missing/ambiguous, legacy path mismatch, metadata block status, identity/version/base/conflict signals.
- Upgrade guide: `docs/upgrade-0.9.0.md`.

### Changed

- Default `syncCoreMode` is `v2` (legacy fallback remains in settings).
- Push/Pull content preparation shares v2 core-bridge when mode is v2.

### Compatibility

- Wiki.js editor-path metadata verification done on 3.6.0; Bearer API round-trip / path-case / page-move probes via `npm run live:wiki-compat` when `WIKI_JS_API_TOKEN` is set. See `docs/compatibility/wikijs-metadata-block.md`.
- Obsidian syntax support matrix: `docs/obsidian-syntax.md`.

### Upgrade

See `docs/upgrade-0.9.0.md`. Backup vault and `.wiki-sync/config.yaml` before switching.
