# 迁移说明

本页说明如何升级本插件、迁移设置，以及新旧字段如何并存。升级前请备份库目录里的 `.obsidian/plugins/obsidian-wiki-sync/data.json`，但不要把该文件或其中的令牌提交到 Git、发到聊天里或贴进 Issue。

## 版本要求

当前版本是 0.9.0（作者 ckfine），需要 Obsidian 1.11.5 及以上。个人访问令牌通过 `SecretStorage` 保存在本机密钥库，不会写入 `data.json`。

`.wiki-sync/config.yaml` 的当前正式格式是 `schemaVersion: 2`。旧 v1 `documents` / `rules` 配置会在读取时转换到内存供预览和同步使用；只有映射设置页校验通过并由用户保存后才写回 v2。转换前备份原 YAML。转换快照用于回滚；不能无歧义转换为目录前缀的 glob 不会被猜测迁移，需要在 v2 设置页手工配置。迁移不保留任意未知字段。同一站点相同 `remoteRoot` 会被验证器拒绝，即使 locale 不同也不例外，因为反向解析没有 locale 输入。

## 从 0.4.1 升到 0.5.0

覆盖三个插件文件即可，不必改笔记 frontmatter。升级后本机数据会迁到 `schemaVersion` 3，并开始保存独立的 `pullRecords`。打开文档管理中心不会自动访问 Wiki.js；拉取前必须指定本地根目录并预览确认。不要把 `data.json` 或令牌发到聊天或 Issue。

## 从 0.4.0 升到 0.4.1

覆盖三个插件文件即可，不必改笔记 frontmatter。升级后建议用「导出脱敏诊断信息」确认设置开关与计数；不要把 `data.json` 发到聊天或 Issue。附件缓存键在 0.4.1 更细，若同一文件要发到新的目录或语言，可能会重新上传一次。认领和写入保护依赖 GET 返回正文，请确认令牌具备 `pages:write`（或 `read:source`）。

## 从较早版本升级

1. 备份插件目录中的 `data.json`（二进制复制即可）。
2. 用新的 `main.js`、`manifest.json`、`styles.css` 覆盖插件目录里的同名文件，不要改 `data.json`。
3. 重启 Obsidian 并启用插件。启动时会把带 `schemaVersion` 缺失的旧同步记录迁到新字段（`wikiPath`、`contentHash`、`pageId`、`lastSyncTime` 等）。
4. 如果旧 `data.json` 里还有明文令牌，启动时会迁入密钥存储并清空该字段。迁完后不要再把备份里的令牌拷回去。

从 0.1.7 升上来的记录可能还没有远端哈希。如果本地内容没变，下一次同步会先记下远端基线并跳过；如果本地已改，会允许这一次更新并开始记录远端基线，之后按完整的冲突保护执行。

## 兼容的笔记字段

插件不会批量改写已有笔记。下面这些字段在读取时仍然有效，也不要为了“新格式”去整库替换：

- `wikiPath` / `wiki.path`
- `wikiLocale` / `wiki.locale`
- `wikiTitle` / `wiki.title`
- `wikiDescription` / `wiki.description`
- `wikiPublishState` / `wiki.status` / `wikiPublished`
- `wikiTags` / `wiki.tags`

嵌套的 `wiki.*` 优先于同名平铺字段。没有显式路径但命中 `.wiki-sync/config.yaml` 中 rules / documents 的笔记也会进入同步。

## 附件缓存

附件缓存键包含站点、语言、目录、文件名和内容哈希。升级后，旧的 `hash:{siteId}:{hash}` 记录仅在目的地一致时才会被复用。同一文件发布到不同语言或目录时会重新上传，这是预期行为。

## 文档清单与审核

`.wiki-sync/documents/*.yaml` 和审核批次属于库内项目文件，可以进 Git；不要把个人令牌或本机同步基线写进去。页面同步基线仍在本机插件数据中，换机器后不会自动带上冲突保护历史。

## 不自动发生的事

- 不会从 Wiki.js 拉回正文，也不会删除远端页面。
- 不会把仓库推送到 GitHub，也不会在未请求时覆盖远端页面。
- Git / Pull Request 只是预留扩展点，不是已交付的发布通道。
