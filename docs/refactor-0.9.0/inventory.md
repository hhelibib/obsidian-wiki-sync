# 0.9.0 代码盘点与重构映射表（ISSUE-090-001）

- 基线 HEAD：`57af02eb86c84d20ceeef987856b4545ee03e980`
- 插件版本：`0.8.1`
- 盘点日期：2026-12-08（Asia/Shanghai）
- 分支：`feat/plan-07-0.9.0`
- 基线测试：50 files / 248 tests passed；`npm run typecheck` 通过

## 1. 现有目录与职责

| 目录 | 职责 |
|---|---|
| `src/api/` | Wiki.js HTTP/GraphQL 客户端、页面/站点/资产 API、契约与重试 |
| `src/content/` | Frontmatter 解析、路径规范化（会小写化）、Markdown/链接/locale |
| `src/mapping/` | v1 `WikiMappingConfig` 解析、`MappingResolver`、Vault 配置读写、预览 |
| `src/documents/` | Frontmatter 改写、versionCode SemVer、publish/drop、版本/翻译 |
| `src/sync/` | Push 规划/执行、Base 快照、claim、write-guard、统一状态桥 |
| `src/pull/` | Pull 规划/执行/解析/保险 |
| `src/storage/` | data.json 迁移、identity index、records |
| `src/deletion/` | published/drop 安全删除事务 |
| `src/document-center/` | 虚拟列表、增量索引、批量、查询、树 |
| `src/merge/` | 合并会话与 markdown 块差异 |
| `src/collaboration/` | 评审/权限/owners |
| `src/ui/` | 管理中心、同步/拉取视图、冲突与认领弹窗 |
| `src/types/` | mapping/identity/sync/stored/pull/documents |

## 2. Push / Pull 调用链路（现状）

```text
UI / commands
  -> sync/planner + sync/executor   (Push)
  -> pull/planner + pull/executor   (Pull)
  -> MappingResolver.resolve(local + optional wikiPath)
  -> migrateLegacyFrontmatter / version-code gates
  -> baseline store update after success
  -> unified-bridge upsert DocumentSyncState
```

路径与转换逻辑在 Push/Pull 两侧各自拼装，尚无统一 UnifiedMarkdown / PathMapper / MetadataCodec。

## 3. 状态与 Base

- 设备私有：`data.json`（`StoredData` schemaVersion=3）含 records、pullRecords、documentSyncStates、baselineSnapshots、deletion*
- 共享映射：`.wiki-sync/config.yaml`（`WikiMappingConfig` schemaVersion=1），经 `mapping/vault.ts` 读写，不进 data.json
- Base：`src/sync/baseline.ts`（MemoryBaselineStore / BaselineSnapshot）

## 4. 依赖

- YAML：`yaml` 包（parse/stringify）
- Markdown：`marked`
- SemVer：自研 `documents/version-code.ts`（严格门禁，非法/降级阻断）
- Diff/merge：`merge/markdown-blocks.ts` 等

## 5. 现有 → 目标模块映射（渐进，不大搬家）

| 目标模块（07/08 建议） | 现有落点 | 结论 |
|---|---|---|
| MappingConfig v2 | `types/mapping.ts` + `mapping/config.ts` | **扩展**：新增 v2 类型与解析；保留 v1 |
| PathNormalizer | `content/paths.ts`（会 toLowerCase/替空格） | **新增** `mapping/path-normalizer.ts`（不改大小写）；旧函数继续服务 v1 |
| PathMapper | `mapping/resolver.ts` | **新增** `mapping/path-mapper.ts`；Resolver 暂保留兼容 |
| Mapping migration | `storage/migrate.ts`（仅 data.json） | **新增** `mapping/mapping-migration.ts`（config.yaml v1→v2） |
| Frontmatter 分类 | `content/frontmatter.ts` + `documents/frontmatter-rewrite.ts` + `types/identity.ts` | **新增** `metadata/frontmatter-parser.ts`；复用 split/rewrite |
| MetadataCodec | 无 | **新增** `metadata/*` |
| UnifiedMarkdown | `sync/unified.ts` 仅 re-export 状态 | **新增** `transformer/*` |
| DocumentIdentityResolver | `types/identity.ts` + `storage/identity-index.ts` + `sync/claim.ts` | **新增** `identity/identity-resolver.ts`；复用现有 identity |
| VersionGate | `documents/version-code.ts` | **新增薄封装** `sync/version-gate.ts` 共用入口 |
| BaseSnapshotStore | `sync/baseline.ts` | **扩展/适配**，统一字段到 0.9 模型 |
| ConflictAnalyzer | `merge/*` + conflict UI | **新增** `sync/conflict-analyzer.ts`，复用块 diff |
| SyncOrchestrator | `sync/executor.ts` + `pull/executor.ts` | **新增** pipeline，渐进接入两端 |
| UI mapping/migration | `settings.ts` + document-center | E5：扩展现有设置/中心，不另起大目录除非必要 |

## 6. 兼容约束

1. 严格 SemVer 降级保护不得放松。
2. `wikiPublishState: published | drop` 与安全删除事务不得改语义。
3. 虚拟列表 / 增量索引 / 批量入口保留。
4. 旧 `wikiPath` / `wikiTitle` 只兼容读；新文档不依赖。
5. 缺 `versionCode` → `needsVersionInitialization`，禁止伪造 `1.0.0`。
6. 配置非法不得覆盖最后有效配置；迁移失败可回滚。

## 7. 渐进顺序

E0 盘点（本文）→ E1 mapping v2 + PathMapper → E2 metadata → E3 transformer → E4 sync core 接入 → E5 UI/迁移/回归；版本在核心接入后 bump `0.9.0`。

## 8. E0+E1 本轮结果（2026-12-08 Asia/Shanghai）

- 分支：`feat/plan-07-0.9.0` @ `3a9c6aad37a719c73cdc0e630be170204925e85d`
- 开工前：50 files / 248 tests；完成后：54 files / 275 tests
- typecheck + check:compat 通过；版本仍为 0.8.1
- 未 push

## HEAD 进展（相对 0.8.1 基线）

- 基线：`57af02eb86c84d20ceeef987856b4545ee03e980`（0.8.1）
- 对齐开发后续 HEAD：见仓库 `feat/plan-07-0.9.0` 最新 commit（本轮接入 SyncOrchestrator 主链路）
- 配置落盘结论（维持）：
  - 共享映射：`.wiki-sync/config.yaml`（vault）
  - 设备私有：`data.json`（records / baselines / documentSyncStates）
  - 迁移快照：`.wiki-sync/mapping-migration-snapshot.json`
- 默认生产路径：`syncCoreMode=v2` → `live-v2-sync` → `runSyncOrchestrator`
- Wiki.js 元数据实例验证（090-002）：**已在 Wiki.js 3.6.0（book.selflove.top）验证**（2026-12-08 Asia/Shanghai；独立 Bearer token API 客户端未测），详见 `docs/compatibility/wikijs-metadata-block.md`。

## HEAD 进展（附件 + 错误码 + 090-053 mock）

- 分支：`feat/plan-07-0.9.0`
- 本轮：v2 Push 接通 vault 附件上传（`src/sync/live-v2-assets.ts`）；`SyncErrorCode` 接入 orchestrator / live-v2 / PullItemResult；090-053 集成回归扩测（本地 mock）。
- 真实 Wiki.js 实例验证（090-002）：**已在 Wiki.js 3.6.0（book.selflove.top）验证**（2026-12-08 Asia/Shanghai；独立 Bearer token API 客户端未测），详见 `docs/compatibility/wikijs-metadata-block.md`。
- 未 push。
