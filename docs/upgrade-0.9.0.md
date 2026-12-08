# 升级到 0.9.0

## 版本

- 插件：`0.9.0`
- 基线：`0.8.1` @ `57af02e` → 当前重构分支 `feat/plan-07-0.9.0`

## 行为变化摘要

1. **映射 schema v2**：多站点 / 多目录 PathMapper；设置页可编辑；迁移快照可回滚（`.wiki-sync/mapping-migration-snapshot.json`）。
2. **Frontmatter 分层** + **元数据块**往返；命令「Frontmatter 迁移预览与确认」。
3. **默认同步核心 `syncCoreMode: v2`**：Push/Pull **默认走 SyncOrchestrator**（PathMapper、Identity、VersionGate、ConflictAnalyzer、统一 BaseSnapshotStore、documentId 锁）。`legacy` 可回退到 0.8.1 engine/executor 路径。
4. **Pull**：`wikiJs → Unified → Obsidian`；坏块/重复/不支持 schema **不覆盖**本地属性。
5. **Obsidian 语法**：`[[ ]]` / `![[ ]]` 在 Unified→Wiki.js 路径转换（见 `docs/obsidian-syntax.md`）。
6. 管理中心诊断列（含 markdown/base 上下文）。

## 升级步骤

1. 备份 Vault 与 `.wiki-sync/config.yaml`。
2. 安装 0.9.0，重启 Obsidian。
3. 确认设置「同步核心」为 **v2**（推荐）。
4. 打开「映射配置（schema v2）」核对并保存；如需撤销迁移用「回滚映射配置」。
5. 运行「Frontmatter 迁移预览与确认」。
6. 小范围 Push/Pull 验证后再全库。

## 本轮增量（附件 / 错误码 / 回归）

1. **v2 附件上传**：默认 orchestrator Push（`live-v2-sync` → `preparePushMarkdownWithVaultAssets`）对齐 legacy `transformMarkdown`：vault 附件/嵌入在推送前解析并 `uploadAsset`，写入资产缓存后再进入 Unified 管道。
2. **07 §11 错误码**：`SyncErrorCode` 接到 `OrchestratorResult` / `SyncItemResult` / `PullItemResult`（v2 失败路径带 `code`，`message` 保留兼容）。
3. **090-053**：`tests/integration/push-pull-pipeline.test.ts` 增补文件夹范围、映射歧义/碰撞、版本降级阻断、legacyPathMismatch 推断、删除/drop 安全路径等可本地 mock 场景。真实 Wiki.js 元数据块实例验证**已在 Wiki.js 3.6.0（book.selflove.top）验证**（2026-12-08 Asia/Shanghai；独立 Bearer token API 客户端未测），见 `docs/compatibility/wikijs-metadata-block.md`（090-002）。

## 回退

- `syncCoreMode: legacy` → 旧 Push/Pull 执行器（仍保留门禁包装）。
- 映射 YAML：命令「回滚映射配置迁移快照」。
