# AGENTS.md — dsh-xueqiu 代理协作指南

## 单一真源与生成物（红线）

- 手写真源：`src/host/*.js`、`src/client/*.js`（入口 `plugin.js`）、`src/index.js`（host 静态入口，两行再导出）。
- 生成物三个，**禁止手改**：`dynamic/host.js`、`dynamic/client.js`、`src/client/index.js`（含 vendored KLineChart）。
- 改完真源必须 `npm run generate` 重新生成；`check:fast` 第一步校验 drift。
- 生成物随真源改动一并提交。提交规范：Conventional commits（`fix:` / `feat:` / `refactor:` / `docs:` / `fix(ci):` / `chore:`）。

## 质量关卡与发布

- `npm run check` 全量（含 strict 静态冒烟，**发版前必跑**）/ `npm run check:fast` 快速（drift + 语法 + 离线套件）。
- 内核兼容性三件套（2026-12-28）：`engines.dsh` 声明支持范围（失配时插件页可见报错，不再静默 pending）；`dsh-canary` 每日对 @latest 巡检（红灯→自动 issue）；DSH 升级排查 SOP 见 `docs/dsh-upgrade-checklist.md`（改 inject 键/接触面相关代码后须同步 CI 钉版 + e2e 哨兵 + engines.dsh + README 矩阵）。
- 浏览器 E2E：`E2E_PORT=3080 pnpm exec playwright test -c e2e/playwright.config.mjs`（~1 分钟）；改 e2e 前必读 `docs/E2E-PLAYWRIGHT.md`。
- 发布：权威流程见 `docs/RELEASE.md`（checklist + trusted publishing 三坑 + 失败排障）。tag 推送即由 `.github/workflows/publish.yml` 自动 npm publish（OIDC，无 token）；手动 `npm publish` 仅作兜底，且**必须显式指定官方 registry**（本机 `~/.npmrc` 指向 npmmirror）。发版硬约束：**HEAD CI 必须 success**（`gh run list --limit 1`），红灯禁止发版。

## 网络传输与 QA 控制面（2026-12-23 重构后）

- 传输是**进程内 fetch 单一路径**（`src/host/transport.js`）：无 shell+curl 兜底、无降级窗口、无 `XQ_TRANSPORT` 开关；匿名 cookie 播种只走 `fetchSeed`。改动传输先读该文件头注释。
- 离线 QA 控制面是**脚本化 fetch**：`makeCtx({ fetch })` 经 `pluginApi`（或手动包装）装到 `globalThis.fetch`——插件在 `apply()` 时读取，与生产同源。fixture 用 `makeFakeFetch`（按 URL 子串匹配，支持 `{text}` / `{setCookie}` / `__throw` / `__hang`）。**离线测试绝不打真实网络**；新增用例禁用 shell 注入（shell 服务仅剩登录文件 chmod 一个用途）。
- 云端自选同步健康：`watchlist.get` / `login.status` 返回 `sync` 字段（`loggedIn`/`ok`/`okAt`/`failAt`/`error`），客户端警告条在 `sync.loggedIn && sync.error` 时**全 tab 横幅显示**（登录面板打开时隐藏——面板内已有同一错误行；2026-12-25：仅自选 tab 显示的弱提示被实证"两周无感知"）。`login.status` 的 `expired` **只认远端证据**（cookie 类同步失败 / 传输层 M6 降级记忆），本地 JWT exp 预判已废弃——`xq_id_token.exp` 与 `xq_a_token` 服务端有效性互不跟随，JWT 仅作 uid/screenName 展示回退。改自选同步逻辑先读 `maybeAutoSync` 注释——静默节流重试 + 失败落盘是**有意设计**（防请求风暴），别当 bug 改掉。

## 测试时钟接缝（qa 专属 env）

- `XQ_GATE_TIMEOUT_MS` / `XQ_BACKOFF_BASE_MS` / `XQ_SEED_WAIT_MS`（unit/edge 顶部设置）。
- **生产环境勿设置**——同名变量会静默改小生产看门狗/退避/预播种预算。

## 功能边界（2026-12-22 裁定，勿再提议）

只做雪球本身有的能力。以下已裁定**不做**，竞品有也不构成差距：

- 行情终端向功能：持仓台账、目标价/预警通知、AI 分析编排、模拟盘/量化/自动交易、板块热力图/资金流/盘口/加密/基金。
- 实时订阅（stock-realtime 内网长连接）：公司内部基础设施，公开插件不得内嵌内网地址/私有协议/内部鉴权（`~/workspace/xueqiu/stock/stock-realtime-terminal` 仅作认知参考）。
- 兜底数据源（腾讯/东财等）：数据源只有雪球；链路被风控打死时的正确行为是诚实报错并引导粘贴 Cookie（`seed_blocked` 快速失败路径已具备）。
- 自选分组：暂不做（12 只容量不需要；将来若做直接展示雪球云端分组）。
- 7×24 快讯：**维护降级**（上游要求登录且 Cookie 约 3 天过期，匿名通道被拒）——除安全修复不投入专项维护，失效路径保证面板明确提示即可。

边界内的方向见 `docs/competitors-20261222.md` 第五节。

## 文档分工

- 更新日志只维护 `CHANGELOG.md`；README / README.en 是首屏转化页，不放版本史。
- 发布踩坑与流程：`docs/RELEASE.md` ｜ E2E：`docs/E2E-PLAYWRIGHT.md` ｜ 竞品分析：`docs/competitors-20261222.md`。
