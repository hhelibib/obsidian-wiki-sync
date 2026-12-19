# 路径大小写与页面移动稳定性

- 状态：路径大小写已在实例确认（唯一性不区分大小写）；页面移动因 REST PATCH 不改路径而无法通过 API 验证
- 日期：2026-12-19（Asia/Shanghai）

## 路径大小写

- 未确认实例前：不折叠大小写（`src/mapping/path-normalizer.ts`）
- 探测脚本：`npm run live:wiki-compat` → `probes.path-case`
- 大小写探测必须对同一随机路径仅改变大小写；不同后缀属于另一条路径，不能用于判断大小写唯一性。

## 页面移动后 pageId

- 仅允许移动自建探测页（脚本创建 `obsidian-wiki-sync-move-probe-*`，测完删除）
- 探测脚本：`probes.page-move`
- REST PATCH 返回 200 但读回路径未改变时，脚本记录 `unsupported`（接口行为已观察，页面移动能力不可用），不会将其混为 pageId 稳定性验证。
- 插件身份层：`assertStableDocumentIdAfterMove`（documentId 不随路径变）

## 运行方式

脚本只使用随机命名的临时草稿页，并在 `finally` 中清理本轮创建的页面。环境变量配置和自动生成的脱敏结果见[实例验证方法](live-test-method.md)。旧版实测结果如下，仅代表当时的私有实例状态。

本文不含任何账号、邮箱、token 或密码。

## 实例实测（2026-12-19 22:43–22:45 Asia/Shanghai）

访问方式：Obsidian 运行时 eval 调用测试库已加载插件的 Bearer 令牌（whoami 200）；令牌未打印、未落盘。实例 Wiki.js 3.6.0。

### 路径大小写（07 §4.2 / §15 风险 3）

- 自建草稿探测页 obsidian-wiki-sync-case-probe-<ts>，存储路径保留创建时的小写。
- 以全大写、混合大小写路径再次创建：均返回 **409 pageDuplicatePath**（A page already exists at this path）。
- pages/search?path= 精确大小写能找到；全大写 / 混合大小写查询返回空 → 搜索接口本身区分大小写。
- 结论：实例的**路径唯一性不区分大小写**，但存储路径保留原大小写。
- 代码对齐：v2 路径规范化仍不改写大小写（保留存储大小写）；PagesApi.findPage 先精确匹配，再用 tree 做不区分大小写的匹配并返回实例上存储的路径，避免仅大小写不同的本地路径查找失败后创建时撞 409。搜索回退只在服务端返回了大小写变体时才能匹配。
- 单测：tests/api/pages-api.test.ts 新增 2 例。

### 页面移动后 pageId（07 §15 风险 4）

- 自建草稿探测页 obsidian-wiki-sync-move-probe-a-<ts>。
- 通过 REST PATCH 尝试改路径：完整正文 + 新路径、移入文件夹、仅 path、path + locale、带前导 / 的路径，均返回 200 “Page updated successfully.”，但读回 path 始终是原路径，tree 中新路径不存在。
- 结论：**该实例的 REST PATCH 不执行页面移动**，无法通过 API 制造一次真实移动，因此“移动后 pageId 是否稳定”仍未验证。上述 PATCH 前后 pageId 不变，但这不是移动后的证据。
- 修订标识：页面响应没有 revisionId 字段；hash 在内容被修改后保持不变，不是内容修订标识；updatedAt 每次 PATCH 都会变化（即使路径未变），不能作为可靠修订标识。

### 清理

- 探测页全部删除（DELETE 204）；复查 tree 中无探测页，无残留探测文件夹。
- 未移动、删除或覆盖任何业务页、规划页、手册页。

