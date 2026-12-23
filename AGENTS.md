# AGENTS.md — dsh-xueqiu 代理协作指南

## 项目要点（改代码前必读）

- **单一真源**：手写源只有 `src/host/*.js` 与 `src/client/*.js`（入口 `plugin.js`），
  以及 `src/index.js`（host 静态入口，两行再导出）。生成物三个——`src/client/index.js`
  （含 vendored KLineChart）、`dynamic/host.js`、`dynamic/client.js`——**禁止手改**。
- 改完真源必须 `npm run generate` 重新生成；`check:fast` 第一步校验 drift。
- 质量关卡：`npm run check`（全量）/ `npm run check:fast`（快速）。细节见 `docs/RELEASE.md`。
- 浏览器 E2E（Playwright 试点）：`E2E_PORT=3080 pnpm exec playwright test -c e2e/playwright.config.mjs`（~1 分钟）。
  踩坑与架构见 `docs/E2E-PLAYWRIGHT.md`——改 e2e 前必读，尤其 `rpc()` 返回值取 `data.badgePos`、
  种子会话模板必须匹配当前 dsh 会话格式迁移链。
- **测试时钟接缝**（2026-12-15）：`XQ_GATE_TIMEOUT_MS` / `XQ_BACKOFF_BASE_MS` / `XQ_SEED_WAIT_MS`
  是 qa 专属 env（unit/edge 顶部设置），**生产环境勿设置**——同名变量会静默改小生产看门狗/退避/预播种预算。

## 发布流程

权威出处见 `docs/RELEASE.md`（checklist + 发布时序 + changelog 规范）。两条硬约束：
**HEAD 的 CI 必须 success**（`gh run list --limit 1`），红灯禁止发版；
**npm 发布由用户手动执行**（需 2FA，代理无法代办；默认 `~/.npmrc` 指向 npmmirror，
必须显式指定官方 registry）。

## 提交规范

- Conventional commits：`fix:` / `feat:` / `refactor:` / `docs:` / `fix(ci):` / `chore:`。
- 生成物（dynamic/*、src/client/index.js）随真源改动一并提交；`src/index.js` 是手写再导出。

## 功能维护策略（2026-12-15 起）

- **产品边界（2026-12-22 裁定，2026-12-23 补充）**：只做雪球本身有的能力，不造雪球之外的功能。**不做**：持仓台账、目标价/预警通知、AI 分析编排、模拟盘/量化/自动交易、板块热力图/资金流/盘口/加密/基金等行情终端向功能；**实时订阅（stock-realtime 内网长连接）也不做**——那是公司内部基础设施，公开插件不得内嵌内网地址/私有协议/内部鉴权（ ~/workspace/xueqiu/stock/stock-realtime-terminal 为内部参考实现，仅作认知参考）。自选分组暂不做（12 只容量不需要；将来若做直接展示雪球云端分组）。**不做兜底数据源**（腾讯/东财等）——数据源只有雪球；链路被风控打死时的正确行为是诚实报错并引导粘贴 Cookie（`seed_blocked` 快速失败路径已具备）。竞品有这些不构成差距——勿再当作缺口提议。边界内的方向见 docs/competitors-20261222.md 第五节。
- **7×24 快讯处于维护降级**：上游要求登录且 Cookie 约 3 天过期，匿名通道被拒。
  除安全修复外不投入专项维护；失效路径保证"面板明确提示"即可。不要为它扩功能。
  （对应 UI 侧失效提示已存在；发版说明里无需重复声明。）
- 更新日志只维护 `CHANGELOG.md`（2026-12-15 从双语 README 拆出）；README/README.en
  只留指向 CHANGELOG 的指针。
