# Wiki.js 元数据块兼容性验证（ISSUE-090-002）

- 状态：**未在真实 Wiki.js 实例验证**（阻塞）
- 日期：2026-12-08（Asia/Shanghai）
- 基线插件：0.8.1 / `57af02e`

## 阻塞原因

本轮开发环境无法安全访问用户 Wiki.js 实例（禁止读取 `data.json` / SecretStorage 中的 token；未提供可验证的匿名或测试端点）。因此**不能**声称 API 往返、编辑器保存或 sanitizer 行为已通过。

## 推荐标识方案（待实例验证后锁定）

优先方案（机器载荷事实来源）：

```markdown
<!-- obsidian-wiki-sync:metadata:start -->
```yaml
obsidian-wiki-sync-metadata:
  schemaVersion: 1
  properties:
    # Obsidian user frontmatter keys...
```
<!-- obsidian-wiki-sync:metadata:end -->
```

设计要点：

1. 唯一标识键：`obsidian-wiki-sync-metadata`（解析不依赖 HTML 注释也能找到 fenced YAML）。
2. HTML 注释仅作辅助边界；若 sanitizer 删除注释，仍应以 fenced 标识解析。
3. 若实例改写/剥离 fenced YAML，备选：HTML comment 内嵌 base64/JSON（仍需实例验证），或 Wiki.js 自定义字段（若 API 支持）。
4. 多块 / 损坏 / 未知 schema：**禁止**静默覆盖本地属性。

## 待验证清单（有实例后执行）

| 项 | 步骤 | 期望 |
|---|---|---|
| API 写读 | 通过 API 写入含元数据块正文后读取 | 原文保留 |
| 编辑器往返 | Markdown 编辑器打开并保存 | 注释与 fence 保留 |
| Sanitizer | 预览/发布 HTML | 注释是否被删；代码块是否改写 |
| 渲染 | 页面展示 | 机器块可见性可接受或可折叠 |
| 标识稳定性 | 仅靠 `obsidian-wiki-sync-metadata` 解析 | 无注释仍可 decode |

## 结论

- **未验证**：不得在验收中勾选「真实实例兼容」。
- MetadataCodec（E2）可按上述标识实现，并在代码/文档标明「实例验证待补」。
- 建议下一轮在可安全提供测试站点或一次性只读验证环境后补跑本清单，结果追加到本文文末。

## 0.9.0 状态更新（2026-12-08 Asia/Shanghai）

仍**未**在真实 Wiki.js 实例完成往返验证（无安全访问；禁止伪造结果）。插件侧编解码与重复/损坏拒绝策略已落地单测；实例验证清单见上文，有安全访问后再勾选。
