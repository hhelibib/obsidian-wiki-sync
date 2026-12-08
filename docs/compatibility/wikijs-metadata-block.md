# Wiki.js 元数据块兼容性验证（ISSUE-090-002�?
- 状态：**未在真实 Wiki.js 实例验证**（阻塞）
- 日期�?026-12-08（Asia/Shanghai�?- 基线插件�?.8.1 / `57af02e`

## 阻塞原因

本轮开发环境无法安全访问用�?Wiki.js 实例（禁止读�?`data.json` / SecretStorage 中的 token；未提供可验证的匿名或测试端点）。因�?*不能**声称 API 往返、编辑器保存�?sanitizer 行为已通过�?
## 推荐标识方案（待实例验证后锁定）

优先方案（机器载荷事实来源）�?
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

设计要点�?
1. 唯一标识键：`obsidian-wiki-sync-metadata`（解析不依赖 HTML 注释也能找到 fenced YAML）�?2. HTML 注释仅作辅助边界；若 sanitizer 删除注释，仍应以 fenced 标识解析�?3. 若实例改�?剥离 fenced YAML，备选：HTML comment 内嵌 base64/JSON（仍需实例验证），�?Wiki.js 自定义字段（�?API 支持）�?4. 多块 / 损坏 / 未知 schema�?*禁止**静默覆盖本地属性�?
## 待验证清单（有实例后执行�?
| �?| 步骤 | 期望 |
|---|---|---|
| API 写读 | 通过 API 写入含元数据块正文后读取 | 原文保留 |
| 编辑器往�?| Markdown 编辑器打开并保�?| 注释�?fence 保留 |
| Sanitizer | 预览/发布 HTML | 注释是否被删；代码块是否改写 |
| 渲染 | 页面展示 | 机器块可见性可接受或可折叠 |
| 标识稳定�?| 仅靠 `obsidian-wiki-sync-metadata` 解析 | 无注释仍�?decode |

## 结论

- **未验�?*：不得在验收中勾选「真实实例兼容」�?- MetadataCodec（E2）可按上述标识实现，并在代码/文档标明「实例验证待补」�?- 建议下一轮在可安全提供测试站点或一次性只读验证环境后补跑本清单，结果追加到本文文末�?

## 0.9.0 状态更新（2026-12-08 Asia/Shanghai�?
�?*�?*在真�?Wiki.js 实例完成往返验证（无安全访问；禁止伪造结果）。插件侧编解码与重复/损坏拒绝策略已落地单测；实例验证清单见上文，有安全访问后再勾选�?

## 严格对齐下的正式阻塞�?90-002�?
- 日期�?026-12-08（Asia/Shanghai�?- 状态：**未在真实 Wiki.js 实例验证**（正式阻塞，非“暂缓口头说明”）
- 原因：本环境禁止读取 `data.json` / SecretStorage 中的 token；未提供可安全使用的测试端点或用户当面授权的非密钥验证通道。因�?*不能**声称 API 往返、编辑器保存�?sanitizer 行为已通过�?
### 复现 / 解锁步骤（有安全访问后）

1. �?Obsidian 中已配置�?Wiki.js 地址�?Token（密钥留�?SecretStorage）�?2. 使用插件「测试连接」确认站点可达（勿导�?token）�?3. 对测试页写入�?`obsidian-wiki-sync-metadata` 块的正文，经 API 读回�?4. �?Wiki.js Markdown 编辑器打开并保存，再读回�?5. 检查预�?发布 HTML 是否剥离注释或改�?fenced YAML�?6. 将实例版本与结论写入本文「已验证」小节（版本号、日期、通过/失败项）�?
**在完成前�?.9.0 DoD 中“Wiki.js 实例兼容性有记录”仅能记为阻塞项；编解码单测不能替代�?*
