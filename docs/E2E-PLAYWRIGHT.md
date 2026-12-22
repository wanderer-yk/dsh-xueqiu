# 浏览器 E2E（Playwright 试点）

> 状态：2026-12-14 全量替换完成——旧方案 17 项 pass 断言全量迁移（badge.spec.mjs 10 测试：7 必跑 + 3 带环境豁免守卫——行情/热榜/快讯）进 CI 门禁
> （`e2e-playwright` job），全套件 ~1.1 分钟；旧 `browser-interact.sh`/`e2e-ci-boot.sh`/agent-browser 依赖已删。
> 回滚：revert「ci(e2e)/feat(e2e) 删旧 lane」相关 commit（2026-12-14 当日）。

## 快速运行

```bash
cd dsh-xueqiu
E2E_PORT=3080 pnpm exec playwright test -c e2e/playwright.config.mjs
# 单条：… playwright test … --grep "拖拽"
```

前置：`@playwright/test`（devDependency，已锁 1.58.2）+ Chromium 二进制
（`pnpm exec playwright install chromium`，配置用 `channel: 'chromium'` 复用完整
浏览器跑无头，不需要 190M 的 headless-shell）。本地实例可复用
（`reuseExistingServer: !CI`），反复调试时不重复起停。

## 架构（参照 left0ver/dsh-file-review，同为 dsh web 插件）

| 文件 | 职责 |
|---|---|
| `e2e/start-dsh.mjs` | 合成引导实例（移植自 `scripts/e2e-ci-boot.sh`）：settings 跳过 onboarding + 占位 provider、workspace.json、逐行 zstd 种子会话；装插件后**前台**启动 dsh web，由 config 的 `webServer` 托管起停；带 token 的启动 URL 写入 `.e2e/dsh-web-<port>.url` |
| `e2e/auth.setup.mjs` | setup project：导航 launch url 消费单次 token → `storageState` 存 auth cookie，全部测试复用 |
| `e2e/fixture.mjs` | `addLocatorHandler` 自动关遮罩（Preview Notice 等，按钮 disabled 时等 enabled）；`rpc()` 走页内同源 fetch；`openConversation()` 展开会话树点叶子（带验证-重试循环） |
| `e2e/badge.spec.mjs` | 核心断言：挂载结构 / 拖拽+持久化 / 越屏 99999 恢复钳制+落盘 |

断言全部 `expect.poll` 事件驱动等待（宿主落盘以 `ui.get` 的 **`data.badgePos`** 为准）。

## 踩坑记录（都在同一天实证，复发时先查这里）

1. **`rpc()` 返回 `{ok, data:{badgePos}}`**——取值必须 `.data.badgePos`。少一层拿到
   的 undefined 与"持久化失败"症状完全相同，曾把排查引向假竞态（2026-12-14 主犯）。
2. **Preview Notice 的 Continue 在 "Loading models..." 期间 disabled**——
   `addLocatorHandler` 里要等 enabled 再点，否则每次操作卡满超时（flaky 主源之一）。
3. **徽章拖拽/落盘链路需要真实会话视图**：点 "New Session" 不行（面板 dock 会挂载但
   拖拽不生效），必须从侧边栏树点开已有会话；空会话（无 turn 记录）也可以。
   会话视图证据用 `[role=tab]`（Chat/对话），**不要用 composer placeholder**
   （空会话与欢迎页措辞不同）。
4. **`ui.set` 只传 `badgePos`/`badgeW`**（已验证组合）；带 `open`/`dockH` 会被宿主
   校验拒绝。写入会与客户端 hydrate 后的防抖 saveUi 竞态（旧值反扑）——写后验证，
   未收敛则重设（5 轮上限）。
5. **dsh web 启动默认弹系统浏览器**，脚本场景必须加 `--no-open`。
6. **token 单次消费**：launch url 的唯一一次消费留给 setup 的浏览器导航；
   就绪探测只认日志里出现 token，不许 curl 验证。脚本类工具消费 token 后，
   **后续所有调用必须走 cookie jar**（`curl -b`）——query token 已死
   （static-smoke gate 6/7 曾犯此错，2026-12-14 修复，本地+CI 双验证）。
7. **种子会话模板必须匹配当前 dsh 的会话格式迁移链**（v0→v3 逐级校验：
   `agent/inbox/spliced` 会被拒、`user/message` 需 source/role/id、
   `assistant/message` 需 message.source/usage + surfaceOp、`turn/end` 需
   reason）。dsh 升级后先看报错里的 "vX-to-vY refuses" 再对齐真实会话记录格式。
8. **auth cookie 名按实例随机派生**（`dsh-auth-<per-instance>`，rc.4 实证 2026-12-22）：
   任何遗留的 `e2e/.auth/storage-state.json`（上次运行/别的实例）都必然失配，而
   auth.setup 有"文件存在即跳过"短路——症状是所有测试卡在 "Connect to this Host"
   配对屏（CI 检出干净故从未暴露，本地 12-15 旧文件实害）。已修：start-dsh.mjs
   启动全新实例时无条件 unlink 该文件。若把 auth 文件挪位，start-dsh 与 auth.setup
   两处路径要同步改。

## 待办（按优先级）

1. ~~迁移其余断言~~（2026-12-15 完成：10 测试——7 必跑 + 3 可豁免，含 review 补迁的行情 3 断言，1.3 分钟）
2. ~~CI 换血~~（2026-12-14 完成：删旧 `browser-e2e` job、agent-browser 依赖与两个旧脚本；
   用户拍板提前于 20-30 轮样本计划，回滚 = revert）——继续积累新 lane 稳定性样本
3. ~~data-testid 锚点~~（2026-12-15 完成：plugin.js 六处埋点，sel 表已切换）
4. ~~本地清理：家目录 `@playwright/test` 摘除；`chromium-1223` 两份缓存（531M）~~
   （2026-12-16 完成：agent-browser 已于 2026-12-14 退役，SMOKE_BROWSER 分支已从
   scripts/static-smoke.sh 删除，浏览器覆盖由本 lane 承担）
5. 远期：受控假 provider 插件（keyless 确定性）、dsh 版本矩阵 + compat lane
   （参照 dsh-sidenote）
