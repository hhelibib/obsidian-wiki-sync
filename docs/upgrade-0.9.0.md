# 升级到 0.9.0

## 版本

- 插件：`0.9.0`
- 基线来自 `0.8.1` 本地重构分支 `feat/plan-07-0.9.0`

## 行为变化摘要

1. **映射 schema v2**：支持多站点 / 多目录映射与双向 PathMapper（与 v1 `.wiki-sync/config.yaml` 并存；可内存迁移）。
2. **Frontmatter 分层**：`wiki.*` 插件属性与 Obsidian 用户属性分离；新文档不再依赖 `wikiPath` / `wikiTitle`。
3. **元数据块**：Obsidian 用户属性可通过 `obsidian-wiki-sync-metadata` 机器块往返 Wiki.js（真实实例兼容验证仍见 `docs/compatibility/wikijs-metadata-block.md`）。
4. **统一同步核心**：身份解析、VersionGate、Base 快照、冲突分析、SyncOrchestrator 已落地；**默认 `syncCoreMode: v2`**，Push/Pull 主链路经 core-bridge 共用版本门禁与 v2 内容准备。若需回退，在设置中将同步核心设为 **legacy**。
5. **严格 SemVer / published|drop / Base 成功后推进**：保持 0.8.1 保证。

## 升级步骤

1. 备份 Vault 与 `.wiki-sync/config.yaml`。
2. 安装/替换插件到 `0.9.0`，重启 Obsidian。
3. 打开设置确认「同步核心」为 `v2`（推荐）或 `legacy`（回退）。
4. 使用 Frontmatter 迁移预览（命令/工具）检查旧字段；冲突项需确认后再执行。
5. 先在测试笔记 Push/Pull，确认路径映射与属性往返。
6. 再扩大到目录/全库同步。

## 回退

- 设置 `syncCoreMode` → `legacy` 后，版本门禁与内容准备回到 0.8.1 入口行为（仍保留新模块代码，但不走 v2 内容编码路径）。
- 配置迁移失败不会覆盖最后有效配置；可从迁移快照回滚 YAML。
