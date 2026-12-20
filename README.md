# Obsidian Wiki Sync

Obsidian Wiki Sync 0.10.0 将 Obsidian Markdown 笔记与自建 [Wiki.js 3](https://js.wiki/) 站点连接起来，支持快速设置、按映射推送、预览后拉取、版本/语言管理和冲突保护。同步操作由用户发起，不会自动删除远端或本地页面。

需要 Obsidian 1.11.5 及以上。接口是 Wiki.js 3 的 REST（`/_api`），不是 2.x 的 GraphQL。

## 安装

把下面三个文件拷到库目录 `.obsidian/plugins/obsidian-wiki-sync/`：

- `main.js`
- `manifest.json`
- `styles.css`

重启 Obsidian，在「设置 → 第三方插件」里启用 **Obsidian Wiki Sync**。

从源码构建：

```bash
npm install
npm run build
```

当前版本 0.10.0，作者 ckfine。首次使用可在插件设置页运行「快速连接 Wiki.js」；`npm run build` 会先做类型检查和单元测试，再打出 `main.js`。

```bash
npm run typecheck
npm test
npm run check
```

`npm run check` 会做类型检查、单元测试、对照公开的 Wiki.js 3 OpenAPI 片段，以及 Obsidian 兼容性检查。仓库中的 `.github/workflows/check.yml` 在代码被推送到 GitHub 之后才会在 Actions 里运行；本地开发不需要推送。

真实 Wiki.js 验证是可选步骤，不会在本地 `check` 中自动执行。切换到可用的专用测试实例后，按 [`Wiki.js 实例验证方法`](docs/compatibility/live-test-method.md) 配置环境变量并运行 `npm run live:wiki-compat`；脚本会只操作随机命名的草稿探测页，并保存脱敏结果报告。

测试使用假的地址和占位令牌，不会访问真实的 Wiki.js。插件数据带 `schemaVersion`。没有该字段的旧同步记录（`wikiPath`、`contentHash`、`pageId`、`lastSyncTime`）会在加载时迁到新字段。

## 配置

左侧 Ribbon 提供四个入口：「推送到 Wiki.js」「从 Wiki.js 拉取」「文档管理中心」「版本管理」。也可以用命令面板打开对应视图。插件设置页里仍有连接选项。

| 选项 | 说明 |
| --- | --- |
| Wiki.js 地址 | 站点根地址，例如 `https://wiki.example.com`，不要带 `/_api` |
| 个人访问令牌 | 在 Wiki.js 个人资料的 Access Tokens 里新建，不要用管理后台的 API Key。通过 Obsidian 的 SecretStorage 保存在本机密钥库，不写入 `data.json` |
| 当前站点 | 从实例拉取站点列表后选择同步目标。点「刷新」重新拉取 |
| 默认语言 | 留空则用站点主语言。笔记可用 `wiki.locale` 或 `wikiLocale` 覆盖。Wiki.js 3 的简体中文一般是 `zh-CN`；只写 `zh` 且站点只启用了 `zh-CN` 时会自动对齐。对不上已启用语言时，同步会失败，而不会再报成功 |
| 默认发布状态 | `published` 或 `draft` |
| 附件目录 | 图片和附件上传到这个目录，并保留 Vault 里的相对文件夹。默认 `attachments` |
| 排队服务器渲染 | 保存后请求 Wiki.js 用官方 Markdown 管道重渲染 |
| 测试连接 | 校验 Token，并在还没选站点时解析当前域名对应的站点 |

本机插件数据写在 `data.json`（`schemaVersion`、Wiki.js 地址、站点 ID 和同步记录）。个人访问令牌不在这个文件里：插件用 Obsidian 1.11.4 引入的 `app.secretStorage` 保存它，桌面端从 1.11.5 起由操作系统加密落盘（Linux 需要 kwallet 或 gnome-libsecret）。升级后如果 `data.json` 里还有旧令牌，启动时会迁入密钥存储并清空该字段。密钥存在本机，按库分开，不随 `data.json` 同步。`data.json` 已在 `.gitignore` 里，不要提交。字段结构见 [`data.example.json`](data.example.json)，其中令牌为空。

列出站点需要 Token 具备 `manage:sites`、`access:admin` 或 `manage:system` 之一。没有这些权限时，列表拉不下来，可以手动填写站点 UUID。留空时，同步会使用当前域名对应的站点。

管理后台「API Access」里创建的 API Key 只能代表用户组，Wiki.js 会拒绝用它保存页面。同步要用登录账号自己的个人访问令牌，至少勾选：

- `pages:write`（已包含读取页面）
- `assets:write`

## 笔记

写了 `wikiPath` 或嵌套 `wiki.path` 的笔记会被同步；没有显式路径但命中目录映射或规则的笔记也会被同步。显式路径优先于映射。路径会转成小写，空格和下划线会变成连字符，首尾斜杠会被去掉。长度不能超过 255。旧字段会在读取时兼容，插件不会批量改写已有笔记。

推荐的嵌套写法：

```yaml
---
title: Vue 学习笔记
wiki:
  path: technology/frontend/vue
  title: Vue 3 学习笔记
  description: 可选摘要
  locale: zh-CN
  documentId: vue-notes
  version: "1"
  pageKey: vue-notes/1/zh-CN
  status: published
---
```

旧的平铺字段仍然有效：

```yaml
---
title: Vue 学习笔记
wikiPath: technology/frontend/vue
wikiTitle: Vue 3 学习笔记
wikiDescription: 可选摘要
wikiLocale: zh
wikiPublishState: published
wikiTags:
  - Vue
  - 前端
---
```

| 字段 | 作用 |
| --- | --- |
| `wiki.path` / `wikiPath` | Wiki 页面路径。有显式路径时优先使用；既没有显式路径、又未命中映射的笔记会被跳过 |
| `wiki.title` / `wikiTitle` | 页面标题。未写时用 `title`，再退回文件名 |
| `wiki.description` / `wikiDescription` | 摘要。未写时用 `description` |
| `wiki.locale` / `wikiLocale` | 语言，必须是站点已启用的语言代码，例如 `zh-CN`。未写时用插件默认语言；插件也留空时用站点主语言 |
| `wiki.documentId` / `wiki.version` / `wiki.pageKey` | 稳定文档身份。未写时可由路径、版本和语言推导 |
| `wiki.status` / `wiki.publishState` / `wikiPublishState` | `draft`、`published` 或 `scheduled` |
| `wikiPublished` | `true` / `false`，在没写发布状态时分别表示发布和草稿 |
| `wiki.tags` / `wikiTags` | 标签。未写时用 `tags`。含字母、数字、空格、`.`、`_`、`-` 以外字符的标签会被忽略，并在同步结果里提示 |

正文里的 frontmatter 不会上传。嵌套字段优先于同名的旧平铺字段。

## 目录映射

0.9.0 的正式映射格式为 schema v2，包含 `sites` 与 `mappings`，每条映射明确声明 `mappingId`、`siteId`、`localRoot`、`remoteRoot`、`locale` 和 `enabled`。旧 schema v1 配置可在读取时转换供预览/同步使用；只有在映射设置页校验通过并保存后才写回 v2。转换不保留 v1 任意未知字段；转换前请备份 `.wiki-sync/config.yaml`。无法无歧义转换的 glob 规则需在 v2 设置页手工配置。迁移快照保留原始 YAML，可用于回滚。同一站点相同远端根路径不允许配置多条 locale 映射，因为反向映射无法确定本地目标。

在库根目录放置 `.wiki-sync/config.yaml`，可以为整个文件夹计算 Wiki 路径、版本和语言。这份配置属于项目，可以进 Git；不要把个人令牌或同步记录写进去。

旧 schema v1 配置（以下仅用于说明兼容迁移输入）：

```yaml
schemaVersion: 1
site: example-site
defaultLocale: zh-CN
strategy: hybrid
documents:
  - localRoot: docs/kotlin
    remoteRoot: kotlin
    strategy: separate
    version: "2.0"
    locale: zh-CN
rules:
  - match: journal/**
    strategy: separate
    remotePrefix: diary
    locale: zh-CN
```

旧 schema v1 路径解析优先级：笔记里的 `wiki.path` / `wikiPath`，然后是 `rules`，然后是 `documents`，最后才用顶层 `strategy` 生成默认路径。迁移后的 v2 映射通过显式 `localRoot`、`remoteRoot`、`siteId` 和 `locale` 反向解析；同一站点不可配置相同远端根路径的多条 locale 映射，否则远端路径无法唯一映射回本地。

映射预览只在本地计算，不会访问 Wiki.js，也不会改笔记。打开方式：

- 命令面板：「预览 Wiki 目录映射」
- 同步面板里的「映射预览」按钮

没有配置文件时，预览和同步都只处理写了 `wiki.path` 或 `wikiPath` 的笔记。有配置时，还会列出并发布命中目录或规则的笔记，即使它们还没写显式路径。映射预览和真实同步使用同一套解析器。配置无法解析时，会退回为只处理写了显式路径的笔记。


## 技术版本与多语言

从 0.3.0 起支持技术文档集、版本清单和 Wiki.js 原生语言。清单写在库内 `.wiki-sync/documents/<documentId>.yaml`，属于项目配置，可以进 Git；不要把个人令牌或设备同步记录写进去。技术版本、语言和 Wiki.js 页面历史是分开的。

版本状态：`draft`、`active`、`maintenance`、`deprecated`、`archived`。归档只会改状态，不会删除本地笔记或已发布的历史页面。

同一页面的不同语言共用一个 `pageKey`，Wiki.js 端仍按站点原生 locale 各存一页。更新源语言（例如 `zh-CN`）不会覆盖 `en` / `ja` 的正文，只会把这些语言标记为过期。

复制版本会拷贝目录结构和内容，但会写入新的 `wiki.version`、`wiki.path` 和 `pageKey`。例如创建 Kotlin 2.3 不会改写 2.2 的页面。默认版本只会在该版本发布成功后切换；发布失败时即使勾选了「设为默认」，也会继续沿用原来的默认版本。

打开方式：

- 命令面板：「打开版本管理」
- 同步面板里的「版本管理」按钮

在版本管理里可以新建文档集、新建或复制版本、更改状态，以及按版本、语言批量发布，并查看每种语言的发布状态和翻译是否过期。清单中的本地文件若缺失，会阻止整次版本发布；默认版本只在全部预期页面都成功后切换。按版本发布仍然走现有的单向推送和冲突保护；没有 frontmatter 路径时，可以使用清单里的 `remotePath` 作为路径提示。

## Markdown 与附件

同步时会把笔记正文转换成 Wiki.js 可用的 Markdown：

- `[[笔记]]` / `[文字](笔记.md)` 会解析目标笔记的 `wiki.path` 或 `wikiPath`，生成站点页面链接，并保留标题锚点。
- `![[笔记]]` 和 `![[笔记#标题]]` 会嵌入目标笔记（或指定标题下的段落），而不是当成图片。嵌入循环或过深时改成页面链接。
- 图片会上传后写成图片链接；PDF 嵌入会写成 iframe，普通链接仍指向 PDF。
- 代码块、多反引号行内代码里的 `[[...]]` 和 Markdown 链接不会被改写。
- 同一站点、语言、目录和文件名下，按内容哈希缓存；多个笔记引用相同目的地时不会重复上传。相同字节若发布到不同目录或语言会分别上传。
- 附件上传失败或超过 10 MB 时，该笔记不会发布，以免页面上留下错误链接。

可用命令「预览 Markdown 转换」，或同步面板中的「Markdown 转换预览」，查看转换结果。预览只在本地计算，不会上传附件或访问 Wiki.js。

## 协作与审核

每位使用者使用自己的个人访问令牌，保存在本机 SecretStorage，不写入项目配置或文档清单。同步记录会记下操作者姓名（来自 Wiki.js 本次 whoami）。whoami 失败时不会沿用上次识别到的用户，也不会保存令牌。

笔记和文档清单可以写页面负责人（`wiki.owner`）和语言负责人（`wiki.languageOwner` 或 `wiki.localeOwners`）。按版本批量发布可以先提交审核，再批准或驳回。提交时会锁定内容与清单的 Hash；批准后如果正文、元数据、附件或清单有改动，批次会过期，需要重新提交。这是库内协作记录，不是 Wiki.js 服务端审批。如果在设置里打开「版本发布前需要审核」，未批准或已过期的版本不能批量发布。普通同步默认仍可直接推送，不必走审核，也不必走 Git。

推荐流程：个人 Obsidian → 个人令牌 → 映射预览 → 按需 Push 或 Pull → 检查冲突结果。Push/Pull 都是用户发起的单次操作，不是后台双向自动同步。0.9.0 v2 核心会检查身份、版本门禁和 Base 冲突；遇到冲突或缺少可靠基线时会阻止自动覆盖。Wiki.js 3.6.0 REST PATCH 的页面移动行为尚未得到支持验证；远端无条件写入也不是严格 CAS，跨设备并发编辑仍需人工协调。

## 同步

命令：

- **预览 Wiki 目录映射**
- **预览 Markdown 转换**
- **打开版本管理**
- **同步全部带 wikiPath 的笔记**（名称仍含 wikiPath，实际也包括命中目录映射或规则的笔记）
- **同步当前笔记到 Wiki.js**
- **认领当前笔记的远端页面**
- **导出脱敏诊断信息**

同步会推送写了 `wikiPath` / `wiki.path` 的笔记，以及命中目录映射或规则的笔记。

v2 Orchestrator 的 Push/Pull 共用身份、版本与冲突门禁，并在成功后记录 Base。Pull 若本地与远端不同但没有共同 Base，会阻止覆盖；预览后再次编辑的文件应重新预览。旧版仅含正文的基线按“属性基线未知”处理，不能作为可靠属性合并祖先。写入仍不是严格 CAS；服务端没有可用的 revision/条件写入能力时，跨设备并发存在检查与 PATCH 之间的竞争窗口。路径变更若服务端读回仍为旧路径，会作为失败报告，需人工迁移页面。

从 0.1.7 升上来的旧记录可能还没有远端哈希。如果本地内容没变，同步会先记下远端基线并跳过；如果本地已改，会允许这一次更新并开始记录远端基线，之后就按完整的冲突保护执行。

切换站点后，记录按站点分开，不会拿上一站的页面 ID 去更新新站点。附件按内容哈希跳过重复上传，单文件超过 10 MB 不会上传。

`[[笔记]]` 会转成目标笔记的 Wiki 链接，同时识别 `wiki.path` 和 `wikiPath`。目标笔记没有路径时保持原样，并在结果里提示。图片和 PDF 会先上传再改成 Wiki 上的地址；上传失败时该笔记不会发布。

同步面板会显示映射预览，以及新建、更新、未变化、冲突、远端已改、未覆盖、失败，还有因为没写路径而跳过的篇数。


## 版本与功能

### 0.9.0

- 映射 schema v2（多站点/多映射）与设置页映射管理 UI。
- Frontmatter `wiki.*` 与用户属性分离；元数据块往返；Frontmatter 迁移预览。
- 统一同步核心（身份 / VersionGate / Base / 冲突 / Orchestrator）；默认 `syncCoreMode: v2`，可回退 legacy。
- Obsidian `[[wiki 链接]]` / `![[嵌入]]` → Wiki.js Markdown（详见 `docs/obsidian-syntax.md`）。
- 管理中心增加映射与元数据诊断列。
- 升级说明：`docs/upgrade-0.9.0.md`；变更记录：`CHANGELOG.md`。


### 0.8.0

作者：ckfine。统一文档同步与冲突合并基础（设计 05 阶段一）：

- 统一 DocumentSyncState 与 Base 快照；推送/拉取成功后更新统一基线。
- Markdown 块级三方合并与冲突解决 Modal；确认前再校验本地/远端，确认后写回两边。
- 文档管理中心「解决冲突」进入三方合并流程。

### 0.5.1

作者：ckfine。数据安全修复版（对应 `CODE_REVIEW_0.5.0.md` 的 0.5.1 优先级）：

- 执行前二次校验本地文件存在性与内容 hash；预览后本地新建或修改会阻止写入，要求重新扫描。
- 执行前重新获取远端页面，校验 page id / path / locale / 内容 hash；远端变化同样阻止写入。
- 规划阶段检测最终 `localPath` 冲突（含 Windows 大小写折叠），冲突项全部标记为 error，无隐式保留第一项。
- 收紧 locale 白名单与路径边界检查，拒绝路径穿越。
- `upsertPullRecord` 仅按站点+远端页面+locale 更新，不再按 `localPath` 清掉其他身份的基线。
- 根目录新增 MIT `LICENSE`；`package.json` 声明 `"license": "MIT"`。

### 0.5.0

作者：ckfine。在 0.4.1 的推送、映射、认领、审核和版本管理之上，本版本加入拉取、文档中心和版本变更工作流：

- 独立 Pull Engine：可按指定文件夹或全量扫描预览后拉取；必须指定本地根目录。默认只勾选安全的新建和远端更新。本地有修改时不会被静默覆盖。冲突可保留本地、二次确认后覆盖、另存远端副本或暂不处理。扫描不完整时不推断远端删除，也不会自动删除本地文件。附件在 0.5.0 仍保留 Wiki.js URL。
- 本机独立 `pullRecords`（`schemaVersion` 3）。同一本地路径默认禁止与推送记录重叠。
- 文档管理中心：本地聚合全部 Markdown（含未映射）的推送/拉取/审核/翻译状态。搜索和筛选不联网。检查远端是独立操作。
- Ribbon 四个入口与命令「记录项目功能/缺陷变更」「整理版本变更」。Release Notes 只更新自动生成区块，或在没有标记时写入副本，不覆盖手工文档。
- 只有全部预期页面发布成功才允许切换 `defaultVersion`。本发行说明对应的使用手册在测试库 `使用手册/0.5.0/`（远端 `/usage-guide/0-5-0`），版本入口仍是 `/usage-guide`。

### 0.4.1

作者：ckfine。在 0.4.0 的同步、映射、认领、审核和版本管理之上，本版本补充了契约、稳健性和可维护性：

- 对照公开的 Wiki.js 3 `/_api` OpenAPI 片段做本地校验，不调用 GraphQL，也不编造未文档化端点。
- 收紧请求重试：只对 429、5xx 和已知网络/超时错误退避重试；用户取消不会重试。默认请求超时 30 秒，附件上传 60 秒。
- 写入前的 GET 使用官方查询 `withContent=true`。令牌需要能读取页面源码（`pages:write` 已包含，或另有 `read:source`），否则可能拿不到正文、无法完成认领或写入保护。
- 附件缓存按站点、语言、目录、文件名和内容哈希区分；相同字节发布到不同目录或语言会分别上传。
- 补充 Markdown 兼容性说明，以及迁移、故障排除文档。
- 拆分插件宿主（`WikiSyncHost`），命令模块不再依赖 `main.ts` 的实现细节。
- 新增命令和设置项「导出脱敏诊断信息」，在库内写入 `.wiki-sync/diagnostics-export.md`，不含令牌、站点 URL、邮箱或 JWT。
- 增加可在本地运行的 `npm run check`（类型检查、测试、OpenAPI 片段、Obsidian 兼容性）。仓库中的 GitHub Actions 工作流只有在以后推送到 GitHub 后才会执行。

### 0.4.0

0.4.0 已经具备当前的发布主路径，0.4.1 没有撤回这些能力：

- 写了 `wikiPath` / `wiki.path` 的笔记，以及命中目录映射或规则的笔记，都会进入真实同步；预览和同步使用同一套解析器。
- 兼容旧的平铺字段（`wikiPath`、`wikiLocale`、`wikiTitle`、`wikiDescription` 等）；嵌套 `wiki.*` 优先。
- 冲突保护与成功基线；未解决的冲突不会污染已成功记录。提供「认领当前笔记」。
- 写入前再次 GET 并比较哈希（不是严格 CAS）。
- 技术文档集、版本复制、缺页阻止整次版本发布；默认版本只在全部成功后切换。
- 库内审核批次与内容/清单 Hash 锁定；「版本发布前需要审核」只约束按版本批量发布。
- whoami 失败时不会沿用上次识别到的用户。个人访问令牌保存在 SecretStorage，不写入 `data.json`。
- Push 与 Pull 都通过统一同步核心；冲突、版本门禁和缺少基线时会阻止自动覆盖。
- 页面移动和跨设备严格 CAS 尚未由 Wiki.js 3.6.0 REST 能力验证；路径变更会在写后读回校验，失败时不记为成功。

从更早版本升级时，请先备份 `data.json`（不要把令牌发到别处），再用新的 `main.js`、`manifest.json`、`styles.css` 覆盖插件文件。详见 [迁移说明](docs/migration.md) 和 [故障排除](docs/troubleshooting.md)。

## 文档

- [Markdown 兼容性](docs/markdown-compatibility.md)
- [迁移说明](docs/migration.md)
- [故障排除](docs/troubleshooting.md)

命令「导出脱敏诊断信息」会在库内写入 `.wiki-sync/diagnostics-export.md`。该文件只含版本、开关和计数，不含令牌、站点 URL、邮箱或 JWT。不要把 `data.json` 或备份发给他人。

## 许可证

本项目以 [MIT License](LICENSE) 发布。详见仓库根目录的 `LICENSE` 文件。
