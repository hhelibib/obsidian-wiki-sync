# Obsidian 语法转换（0.9.0 / ISSUE-090-034）

Push 到 Wiki.js 时，统一转换器会在元数据块编码前处理正文中的 Obsidian 链接语法。

## 支持

| 语法 | 结果 |
|---|---|
| `[[Page]]` | `[Page](/Page)` |
| `[[Folder/Page\|Label]]` | `[Label](/Folder/Page)` |
| `[[Page#Heading]]` | `[Page](/Page#heading)`（heading 空格→`-`） |
| `![[image.png]]` | `![image.png](attachments/image.png)`（可配置 assetFolder） |
| `![[path/a.png\|alt]]` | `![alt](path/a.png)` |
| 普通 Markdown 链接/图片 | 原样保留 |
| 围栏代码块内的 `[[...]]` | 不转换 |

## 不支持 / 保守处理

| 语法 | 行为 |
|---|---|
| `![[note]]` 页面嵌入 | 转为普通链接，并产生诊断（Wiki.js 无 Obsidian 级嵌入） |
| `![[img\|100]]` / `100x80` 尺寸 | **保留原文** + 诊断 |
| 未解析目标 | 仍按路径规则生成 href；可选 `resolvePage` 覆盖 |
| Canvas / 复杂嵌入 | 作为附件后缀保留策略外的目标按页面链接处理 |

## 反向（Wiki.js → Obsidian）

`convertWikiJsSyntaxForObsidian` 尽力将站内 Markdown 链接还原为 `[[...]]`，图片还原为 `![[...]]`；外链与复杂标题锚点可能无法完美往返。

## 测试

见 `tests/transformer/markdown-links.test.ts`。
