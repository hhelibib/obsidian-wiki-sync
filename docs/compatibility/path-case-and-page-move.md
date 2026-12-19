# 路径大小写与页面移动稳定性

- 状态：代码策略已按 07 §4.2 / §15 风险 3–4 落地；实例实测待 Bearer 令牌
- 日期：2026-12-19（Asia/Shanghai）

## 路径大小写

- 未确认实例前：不折叠大小写（`src/mapping/path-normalizer.ts`）
- 探测脚本：`npm run live:wiki-compat` → `checks.pathCase`

## 页面移动后 pageId

- 仅允许移动自建探测页（脚本创建 `obsidian-wiki-sync-move-probe-*`，测完删除）
- 探测脚本：`checks.pageMove`
- 插件身份层：`assertStableDocumentIdAfterMove`（documentId 不随路径变）

## 运行方式

```powershell
$env:WIKI_JS_API_TOKEN = '<personal-access-token>'
npm run live:wiki-compat
```

本文不含任何账号、邮箱、token 或密码。
