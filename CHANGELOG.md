# Changelog

## 0.10.0

### Added

- 快速设置向导：检测连接、载入站点与主语言，并根据 Vault Markdown 文件建议本地根目录。
- 首次保存时生成最小 schema v2 映射，已有映射配置不会被快速设置覆盖。
- 设置页新增快速开始入口；高级多站点映射仍可单独编辑。
- 同步面板重排为当前笔记主卡片与折叠的更多操作，减少首次打开时的按钮和信息噪声。
- 升级指南：`docs/upgrade-0.10.0.md`。

### Changed

- 首次配置只需连接站点并确认本地/远端根路径；日常可从当前笔记直接发布。
- 版本号升级至 0.10.0。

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
