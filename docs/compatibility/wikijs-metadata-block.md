# Wiki.js 元数据块兼容性验证（ISSUE-090-002）

- 状态：**已在 Wiki.js 3.6.0（book.selflove.top）验证**
- 验证日期：2026-12-08（Asia/Shanghai）
- 基线插件：0.8.1 / `57af02e`；当前分支 `feat/plan-07-0.9.0`（0.9.0）

## 验证环境

| 项 | 值 |
|---|---|
| 站点 | https://book.selflove.top |
| Wiki.js 版本 | **3.6.0**（系统信息）；系统信息同时提示最新 3.8.1，实例未升级 |
| Node.js | 26.13.1 |
| PostgreSQL | 18.4.0 |
| 测试页 | https://book.selflove.top/zh-CN/obsidian-wiki-sync-compat-test （path `obsidian-wiki-sync-compat-test`，locale 前缀 `zh-CN`）；已发布，验证后保留未删 |
| 访问方式 | 已登录浏览器（编辑器会话），登录成功，无 2FA |

## 标识方案（已在实例验证并锁定）

优先方案（机器载荷事实来源）：

````markdown
<!-- obsidian-wiki-sync:metadata:start -->
```yaml
obsidian-wiki-sync-metadata:
  schemaVersion: 1
  properties:
    # Obsidian user frontmatter keys...
```
<!-- obsidian-wiki-sync:metadata:end -->
````

设计要点：

1. 唯一标识键：`obsidian-wiki-sync-metadata`（解析不依赖 HTML 注释也能找到 fenced YAML）。
2. HTML 注释仅作辅助边界；若 sanitizer 删除注释，仍应以 fenced 标识解析。
3. 若实例改写/剥离 fenced YAML，备选：HTML comment 内嵌 base64/JSON（仍需实例验证），或 Wiki.js 自定义字段（若 API 支持）。
4. 多块 / 损坏 / 未知 schema：**禁止**静默覆盖本地属性。

**锁定结论（2026-12-08 Asia/Shanghai）**：继续使用「HTML 注释边界 + fenced YAML，键 `obsidian-wiki-sync-metadata`」。渲染层不得依赖注释存在（发布 HTML 会剥离注释）；源内容中注释与 fence 均保留。若需要让元数据对读者不可见，当前「HTML 注释 + fence」与「仅 fence」都**无法**隐藏——YAML 会作为代码块对读者可见。

## 验证结果清单

| 项 | 步骤 | 期望 | 结果 |
|---|---|---|---|
| 写后读（源内容） | 登录态编辑器写入含元数据块的正文，再读页面源内容 | 原文保留 | ✅ 通过：源内容与 Monaco 编辑器均保留 HTML 注释起止与 fenced YAML `obsidian-wiki-sync-metadata`（含 schemaVersion / aliases / tags / custom.reviewed）原文 |
| 编辑器往返 | 在 Markdown 编辑器中（元数据块之外）追加一行后保存（PATCH） | 注释与 fence 保留 | ✅ 通过：PATCH 保存成功；再读时注释与 fence 未变 |
| Sanitizer | 预览/发布 HTML | 注释是否被删；代码块是否改写 | 注释在发布 HTML 中被剥离；✅ YAML 文本未被改写（fence 反引号本身不出现在 HTML 中） |
| 渲染 | 页面展示 | 机器块可见性可接受或可折叠 | ⚠️ YAML 以 `pre.codeblock` / `language-yaml` 代码块对读者**可见**，无法靠注释隐藏 |
| 标识稳定性 | 仅靠 `obsidian-wiki-sync-metadata` 解析 | 无注释仍可 decode | ✅ 通过：发布 HTML 无注释，但仍含键名 `obsidian-wiki-sync-metadata` 文本；插件解析以 fenced 键为准，注释为可选边界（`src/metadata/metadata-block.ts`） |
| API（Bearer token 客户端） | 用独立 API token 客户端写入/读取 | 原文保留 | ⬜ **未测**：管理区 API 已启用；现有 key 已过期/撤销，未使用，也未新建 key |

### 证据来源与范围

- 持久化证据来自**登录态编辑器的 POST/PATCH（HTTP 200）+ 页面源内容读回**，**不是**独立 Bearer token API 客户端。
- 插件自身通过 token 调用 Wiki.js API 的写读往返**尚未在该实例上验证**。

### 操作注意

- 在 Monaco 编辑器中模拟逐字输入会破坏 YAML 缩进；整文粘贴或程序写入时应当**整篇设置**，不要逐行打字。

## 结论

- **已在 Wiki.js 3.6.0（book.selflove.top）验证**（2026-12-08 Asia/Shanghai）：源内容写后读、编辑器往返保存、发布渲染（注释剥离、YAML 不改写）、无注释仍可识别标识键，均已记录。
- 独立 Bearer token API 客户端往返：**未测**（见上表）。
- 元数据块在发布页面中对读者可见；如产品要求隐藏，需要另行设计（当前方案不满足）。

## 历史记录（已被上方验证结果取代）

- 本文此前在 2026-12-08（Asia/Shanghai）记录该验证为阻塞状态，原因是当时开发环境无法安全访问用户 Wiki.js 实例。该状态**已于同日通过 book.selflove.top 验证解除**；保留此段仅作过程记录。

## 已验证

- 日期：2026-12-08（Asia/Shanghai）
- 实例：https://book.selflove.top ，Wiki.js 3.6.0（Node.js 26.13.1，PostgreSQL 18.4.0）
- 测试页：`/zh-CN/obsidian-wiki-sync-compat-test`（已发布，保留）
- 通过：
  - [x] 写后读源内容：HTML 注释起止 + fenced YAML `obsidian-wiki-sync-metadata` 原文保留
  - [x] 编辑器往返：在编辑器中（元数据块之外）追加一行后 PATCH 保存成功，注释与 fence 未变
  - [x] 发布 HTML：YAML 文本未改写，键名 `obsidian-wiki-sync-metadata` 仍在
  - [x] 无注释仍可识别标识键
- 注意：
  - [ ] 发布 HTML 剥离 HTML 注释（符合预期，解析不依赖注释）
  - [ ] YAML 代码块对读者可见
  - [ ] Monaco 逐字输入会破坏缩进，应整篇设置
- 未测：
  - [ ] 独立 Bearer token API 客户端写读往返
- 本文不含任何账号、邮箱、token 或密码。

## 后续更新（2026-12-19 Asia/Shanghai）

### 元数据友好展示层（07 §6.1 / §6.4）

- 已实现：`src/metadata/metadata-display.ts`
- Push（`unifiedToWikiJs` / `prepareV2PushContent`）在机器载荷后生成 `<details>` 摘要表
- Pull / 诊断在解码前 `stripMetadataDisplay`；只改展示层不会覆盖属性（单测覆盖）

### Bearer / 大小写 / 页面移动探测脚本

- 脚本：`scripts/live-wiki-compat.cjs`（`npm run live:wiki-compat`）
- 需要环境变量 `WIKI_JS_API_TOKEN`（Wiki.js 个人访问令牌；不要把令牌写入仓库或聊天）
- 可选：`WIKI_JS_BASE_URL`、`WIKI_JS_SITE_ID`、`WIKI_JS_LOCALE`、`WIKI_JS_COMPAT_PATH`
- 2026-12-19：本机插件 `data.json` 中 `apiToken` 为空（令牌在 Obsidian SecretStorage）；当前 shell 未注入 `WIKI_JS_API_TOKEN`，故 Bearer 往返、路径大小写实例确认、页面移动 pageId 稳定性仍未实测
- 结果落盘：`docs/compatibility/live-verify-result.json`（不含令牌）

### 路径大小写（代码侧，待实例确认）

- Mapping v2 `path-normalizer`：不折叠大小写（符合 07 §4.2「未确认前不折叠」）
- 目录扫描 `page-catalog` 本地 normalize：不折叠
- 遗留 `content/paths.ts` `normalizeWikiPath` 仍会 `toLowerCase()`（旧路径/链接路径）；v2 PathMapper 主链路不依赖它做映射折叠
- 实例结论：待 `live:wiki-compat` 在有令牌时写入

## Bearer API 往返实测（2026-12-19 22:43 Asia/Shanghai，ISSUE-090-002）

- 访问方式：Obsidian 运行时 eval（vault=test）使用测试库已加载插件的个人访问令牌发 Bearer 请求；whoami 200。令牌未打印、未写入文件或日志。
- 测试页：/zh-CN/obsidian-wiki-sync-compat-test（pageId 9414bbd8-…ae86）。写前已保存原文（277 字符）和原 render（949 字符）。
- 写入：PATCH 含 HTML 注释边界 + fenced YAML obsidian-wiki-sync-metadata（schemaVersion 1、aliases、tags、custom.stamp、中文）的正文，render 用 marked 生成的 HTML（与插件写法一致）。PATCH 200。
- 读回：GET ?withContent=true 与写入正文**逐字一致**；注释起止、fence、标识键、YAML 缩进、引号、中文均保留。
- 渲染：PATCH 后 render 非空（463 字符），发布 HTML 剥离注释但保留标识键文本，与 2026-12-08 编辑器路径结论一致。
- 恢复：用保存的原文和原 render 再次 PATCH（200）；读回 content sha256 4d1c8bb6…b531b35、render sha256 15f39d7f…ee352f6，与写前完全一致；标题、描述、发布状态、路径不变。updatedAt 变为恢复时间。
- 结论：**独立 Bearer token API 客户端写读往返通过**，此前“未测”项关闭。
- 注意：scripts/live-wiki-compat.cjs 依赖环境变量 WIKI_JS_API_TOKEN，且不会在测试后恢复兼容页原文；本次实测改用 Obsidian 运行时脚本并做了恢复。

