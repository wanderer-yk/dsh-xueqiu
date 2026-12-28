# DSH 内核升级排查 SOP

> 2026-12-28 首版，源自 v1.29.4 → DSH 0.4.0-rc.1 断裂的完整排查实录（timer 服务键
> 迁入 `std:timer`，插件 `inject: ['timer']` 永久 pending、面板消失，用户实证数天后才修）。
> 本文档的目标：下次内核升级（0.5.0 等）来的时候，**照单执行**而不是临场考古。

## 0. 三层防线与各自的回答

| 防线 | 回答的问题 | 失效场景 |
| --- | --- | --- |
| `engines.dsh`（package.json）| 装错内核时**可见报错**（插件页 incompatible-version），不再静默 | 声明范围本身写错/过窄 |
| `dsh-canary` workflow（每日 @latest）| 内核发布 ≤24h 内红灯开 issue，不用等用户 | canary 没跑（见 Actions 页） |
| 本 SOP | 红灯/用户报告后，从定位到发版的固定路径 | — |

## 1. 接触面清单（内核升级时逐项对照的 grep 词表）

插件与 DSH 的全部契约点。内核 upgrade-guide 索引里的破坏项，凡命中下列任意一词都需要人工复核：

| 接触面 | 插件侧位置 | 本次索引检索词 |
| --- | --- | --- |
| Cordis inject 服务键 | `src/host/plugin.js` / `src/client/plugin.js` 顶部 `inject:` | `timer`（std:timer）、`webServer`、`tools`、`shell`、`fs`、`sandboxPolicy` |
| ctx.get 服务键 | host `plugin.js` 多处 `ctx.get('...')` | 同上 |
| client 模块注入包 | `package.json` → `dsh.client.inject` | `client-connection`、`inject` |
| UI slots | client `plugin.js` 的 `slots.inject(...)` | `composer`、`dock`、`overlay`、`toolview` |
| boot 清单（`__DSH_BOOT__`）| 静态冒烟第 4/7 关 | `__DSH_BOOT__`、`boot` |
| client bundle 加载契约 | `src/client/index.js`（`__ModuleLoader__` 工厂）| `client.js`、`ModuleLoader`、`dynamic` |
| web token 鉴权流 | 冒烟脚本 / `e2e/start-dsh.mjs` | `token`、`auth`、`unauthorized` |
| 混入 helper（ctx.timeout 等）| host 调度、client 轮询 | `timeout`、`interval`、`timer` |

## 2. 定位：读内核的升级指南索引（不要凭记忆猜）

安装版索引路径（Desktop 的 app.asar 内，`DSH_INSTALL_DIR` 即 CLI 包目录）：

```sh
printf '%s\n' "$DSH_INSTALL_DIR"   # .../app.asar/dsh/node_modules/@deepseek-ai/dsh
ELECTRON_RUN_AS_NODE=1 "$DSH_NODE_EXECUTABLE" -e \
  "require('node:fs').readFileSync(process.argv[1],'utf8').split(/\r?\n/).forEach((l,i)=>{if(l.startsWith('## '))console.log(i+1,l)})" \
  "$DSH_INSTALL_DIR/docs/upgrade-guide/README.md"
```

版本段规则：`## v<T>` = **离开 vT 进入下一版**的破坏项。从上一基线（如 0.3.0-rc.5）逐段
读到当前运行版（如 0.4.0-rc.1），只读命中第 1 节检索词的条目，读对应
`guide.zh.md` 拿迁移 diff。

## 3. 修复与验证（顺序固定）

1. 只改手写真源 `src/{host,client}/*.js`（红线见 AGENTS.md），改完 `npm run generate`。
2. `npm run check:fast`（秒级：drift + 语法 + 离线套件；QA 断言若钉了旧行为要同步改）。
3. **对新内核跑静态冒烟**（机器上的全局 `dsh` 可能是旧版，务必 `DSH_BIN` 显式指定）：
   ```sh
   # wrapper 示例：桌面版自带 CLI（Electron run-as-node，bin 为 lib/bin.js）
   DSH_BIN=<wrapper或 $(which dsh)> bash scripts/static-smoke.sh
   ```
   7 关全绿 = 安装/组合树/启动/boot 清单/bundle 格式/RPC/栅栏在新内核下成立。
4. **对新内核跑 E2E**（client 层断裂 React 迁移/DOM root 类只有浏览器能抓）：
   ```sh
   DSH_BIN=<新内核> DSH_EXPECTED_VERSION=<其 --version 输出> \
     E2E_PORT=3080 pnpm exec playwright test -c e2e/playwright.config.mjs
   ```
   基线：12 通过 + 1 skip（快讯 tab 维护降级，预期）。
5. `npm run check` 本地 strict 全量（发版硬关卡，必须在未被风控的网络跑）。

## 4. 同步清单（每次内核基线迁移都要动的 5 处）

| 位置 | 内容 |
| --- | --- |
| `.github/workflows/check.yml` | 两处 `@deepseek-ai/dsh@<pin>` 安装行 + 顶注 |
| `e2e/start-dsh.mjs` | `DSH_EXPECTED_VERSION` 默认值（版本哨兵） |
| `package.json` | `engines.dsh` 范围（带 prerelease 后缀写法，`^0.4.0` 会拒绝 rc 版；prerelease 语义见 dsh-doc `references/dsh-version.md`） |
| `README.md` | 首屏安装注释 + "适配内核"行的版本矩阵 |
| `docs/dsh-upgrade-checklist.md` | 本文件：兼容矩阵 + 新踩的坑 |

## 5. 兼容矩阵（内核线 ↔ 插件线）

| dsh 内核 | 可用插件版本 | 原因 |
| --- | --- | --- |
| 0.3.0-rc.1 ~ rc.5 | 1.29.4（最后一代注入 `timer` 旧键）| 0.4.0 移除旧键 |
| 0.4.0-rc.1+ | 1.29.5+（注入 `std:timer`；`engines.dsh: ^0.4.0-rc.1`）| 0.3.x 包体内无 `std:timer`（rc.4/rc.5 包体 grep 实证 0 命中）|

## 6. 发版

照常走 `docs/RELEASE.md`（HEAD check 绿 → tag → OIDC 自动发布 → GitHub Release）。
canary 红灯**不**参与发版门禁——它是观测告警，与 RELEASE.md 的 check 硬关卡互不阻塞。
