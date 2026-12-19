# Wiki.js 实例验证方法

本地 `npm run check` 只验证 mock / OpenAPI fixture，不访问 Wiki.js。需要实测时，使用本页脚本；脚本不会默认连入任何站点，也不会修改预先存在的页面。

## 准备

- 切换到当前可用的专用 Wiki.js 测试实例，避免使用生产站点。
- 创建具有目标站点访问权限、可新建/编辑/删除探测页的个人 Access Token。
- 使用 Node.js 18 或更新版本。
- 记录站点 base URL、site UUID、测试 locale。不要把令牌写进文件或提交到 Git。

## PowerShell 执行

在仓库根目录打开 PowerShell，填入测试环境信息后运行：

```powershell
$env:WIKI_JS_BASE_URL = 'https://your-test-wiki.example'
$env:WIKI_JS_SITE_ID = '<test-site-uuid>'
$env:WIKI_JS_LOCALE = 'en'
$env:WIKI_JS_API_TOKEN = '<personal-access-token>'
$env:WIKI_JS_VERSION = '3.6.x'
npm run live:wiki-compat
```

结果保存在 `artifacts/wiki-compat-<run-id>.json`。也可用 `WIKI_JS_REPORT_PATH` 指定报告路径。JSON 不记录 base URL、siteId、token、token 长度或 pageId；终端也不会打印令牌。

## 自动探测内容与清理

脚本先验证身份，再创建一个带随机 run id 的草稿探测页，检查 metadata 源内容写后读、REST PATCH 页面移动是否生效、同一路径仅改变大小写后的行为。它只删除本次成功创建并记录到内存中的探测页；不会扫描或删除旧页面。报告包含每项 HTTP 状态、观测结果、整体状态和清理状态。REST PATCH 返回成功但读回路径没变时，页面移动记为 `unsupported`，区别于脚本失败。运行期间若进程被强制终止，可能留下本次唯一前缀的草稿页；可按报告中的随机前缀在测试站点人工清理。

`conditionalWrites` 会标记为 `not-tested`：服务端没有可确认的 CAS / ETag 条件写能力时，脚本不会伪造并发保护结论。跨设备并发应在专用测试页上另行设计协调测试。

只把报告中的脱敏结论摘录进兼容性文档。不要提交令牌、站点标识或包含认证信息的环境变量导出。
