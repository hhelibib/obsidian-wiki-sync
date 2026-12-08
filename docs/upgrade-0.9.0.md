# 升级到 0.9.0

## 版本

- 插件：`0.9.0`
- 基线来自 `0.8.1` 本地重构分支 `feat/plan-07-0.9.0`

## 行为变化摘要

1. **映射 schema v2**：支持多站点 / 多目录映射与双向 PathMapper（与 v1 `.wiki-sync/config.yaml` 并存；可内存迁移）。设置页提供映射管理 UI；保存前校验重叠/碰撞/非法路径。
2. **Frontmatter 分层**：`wiki.*` 插件属性与 Obsidian 用户属性分离；新文档不再依赖 `wikiPath` / `wikiTitle`。
3. **元数据块**：Obsidian 用户属性可通过 `obsidian-wiki-sync-metadata` 机器块往返 Wiki.js（真实实例兼容验证仍见 `docs/compatibility/wikijs-metadata-block.md`）。
4. **Obsidian 语法**：`[[链接]]` / `![[嵌入]]` 在 Push 时转换为 Wiki.js Markdown；不支持项保留并诊断（见 `docs/obsidian-syntax.md`）。
5. **统一同步核心**：身份解析、VersionGate、Base 快照、冲突分析、SyncOrchestrator 已落地；**默认 `syncCoreMode: v2`**，Push/Pull 主链路经 core-bridge 共用版本门禁与 v2 内容准备。若需回退，在设置中将同步核心设为 **legacy**。
6. **管理中心诊断**：文档行展示映射缺失/歧义、legacy 路径不匹配、元数据块异常、身份待认领/冲突、版本待初始化、Base 缺失、冲突待处理等。
7. **严格 SemVer / published|drop / Base 成功后推进**：保持 0.8.1 保证。

## 字段归属

| 类别 | 存放位置 | 说明 |
|---|---|---|
| 插件属性 | Frontmatter `wiki.*` | documentId、versionCode、locale、publishState 等 |
| 用户属性 | Obsidian Frontmatter 其它键 | 经元数据块往返 Wiki.js 正文 |
| Wiki.js 页面字段 | API title/path/locale/tags | 不写入用户属性 |

## 升级步骤

1. 备份 Vault 与 `.wiki-sync/config.yaml`。
2. 安装/替换插件到 `0.9.0`，重启 Obsidian。
3. 打开设置确认「同步核心」为 `v2`（推荐）或 `legacy`（回退）。
4. 在「映射配置（schema v2）」核对站点与映射；需要时保存为 v2 YAML。
5. 使用 Frontmatter 迁移预览检查旧字段；冲突项需确认后再执行。
6. 先在测试笔记 Push/Pull，确认路径映射、链接转换与属性往返。
7. 再扩大到目录/全库同步。

## 回退

- 设置 `syncCoreMode` → `legacy` 后，版本门禁与内容准备回到 0.8.1 入口行为（仍保留新模块代码，但不走 v2 内容编码路径）。
- 配置迁移失败不会覆盖最后有效配置；可从迁移快照回滚 YAML。
