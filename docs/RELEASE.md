# 发布流程与质量关卡

## 背景

2025-08-19 的教训（v1.7.0）：动态模式三轮自测全绿，但用户 `dsh plugin add` 静态安装后
`dsh web` 启动即崩（`harness is not defined`）。根因是**两条加载路径的运行时差异没有任何机制强制对齐**：

| 差异点 | 动态（开发模式） | 静态（用户安装） |
|---|---|---|
| Host RPC | `harness.handle()` 门面 | 不存在；须走 `webServer` 路由 |
| Client 载入 | 函数体注入闭包（自带 `React`/`styles`/`host` 符号） | classic script，须 `__ModuleLoader__.load` CJS 工厂 |
| Client→Host | `host.call`（只路由动态注册表） | 同源 `fetch('/xq-rpc')` |

## 三层防护（现状）

1. **源码单一真源** — `src/host/*.js` 与 `src/client/*.js`（真 ESM 模块）是唯一手写源，
   `scripts/gen-static.py` 是迷你 bundler（拓扑排序 + 剥 import/export 拼接单作用域）。
   生成物三个：`dynamic/host.js`、`dynamic/client.js`（函数体，动态/开发形态 + qa 直测）、
   `src/client/index.js`（__ModuleLoader__ 工厂 + vendored KLineChart，静态 client bundle）。
   host 静态入口 `src/index.js` 是手写两行再导出（`export { default } from './host/plugin.js'`）
   ——宿主加载的是普通 ESM，无打包变换即无形态漂移（2026-12 P4 起 v1.7.0 类 host 双形态
   事故面从结构上消失；`qa/unit.mjs --static` 全套重跑相应退役为 `qa/host-entry.mjs`
   入口形态检查）。发布前 `--check` 校验无 drift；bundler 同时强制模块约束（import 仅
   相对单行具名 / 跨模块顶层不重名 / import 名存在性），违规即失败。
   动态/静态差异（样式注入与 RPC 传输）由源码内**运行时接缝**（`typeof styles` /
   `typeof host` 判定）处理，生成器不做语义文本替换。
   ```bash
   npm run generate   # 改完 src/{host,client}/*.js 后重新生成四个安装形态
   ```
   模块化反转（2026-10）的动机：手写源成为真 ESM 后，qa 直接 import 直测
   （`qa/cache.mjs`、`qa/client-pure.mjs` 等不再做标记区/花括号提取），编辑器跳转与
   重构可用；host 静态入口为再导出后，形态漂移面收敛——`qa/host-entry.mjs` 断言入口
   可达且插件面完整（原 `unit.mjs --static` 全套重跑退役，省 60s/次）

2. **静态冒烟关卡** — `scripts/static-smoke.sh` 在隔离 `DSH_HOME` 临时目录里
   走完整用户路径：`dsh plugin add` → `--dump-config` → 真实启动 → boot 清单 → bundle 格式
   （含传输接缝存在性检查）→ `/xq-rpc` 真实行情 → 同源栅栏 403。
   已用 v1.7.0 坏代码做过负向验证：第 3 步必然失败。
   数据关卡分级（P0-C）：`SMOKE_LIVE=strict`（默认，本地/发版 tag）上游错误一律 FAIL；
   `SMOKE_LIVE=warn`（CI PR 路径）上游风控类错误降级为 UPSTREAM_BLOCKED 警告——
   匿名通道是否被雪球边缘拦截取决于出口 IP，与插件好坏无关（2026-10-22 实测教训）。
   ```bash
   bash scripts/static-smoke.sh                    # 无浏览器，strict
   SMOKE_LIVE=warn bash scripts/static-smoke.sh    # 上游错误降级为警告
   ```

3. **发布钩子 + CI** — `npm publish` 前自动跑 `npm run check:fast`（drift + 语法，秒级、本地不起服务）；
   重冒烟（临时 dsh web）**只在 CI** 跑：`.github/workflows/check.yml` 在 push/PR/**发版 tag** 时触发。
   发版时序（2026-12-23 起，trusted publishing OIDC）：推 tag 即由 `.github/workflows/publish.yml`
   自动 `npm publish`——workflow 内先跑 `check:fast` + tag↔package.json 版本一致性校验再发布，
   无需长期 npm token（前置：npmjs.com 包 Settings → Trusted Publisher 配置 GitHub Actions：
   wanderer-yk / dsh-xueqiu / publish.yml）。**推 tag 前确认 HEAD CI 绿灯**，tag 一推就发出去了。
   本地想手动跑全量仍是 `npm run check` / 单跑冒烟 `npm run smoke`（可选，非必须）。

   **Trusted publishing 三个坑（v1.29.2 首发实测，2026-12-24）**——workflow 已内置规避，
   此处留档防回退/防同类问题：
   ① **仓库锁文件是 pnpm-lock.yaml，`npm ci` 直接 usage 退出**（无 package-lock.json）——
      workflow 里必须用 `pnpm install --frozen-lockfile`（需先 `npm i -g pnpm@10`）；
   ② **OIDC trusted publishing 要求 npm ≥ 11.5.1**——Node 22 自带 npm 10.x 不发 OIDC 身份
      声明，registry 把 publish 当匿名 PUT 拒绝，症状是 **E404 Not found - PUT**（不是 401/403）；
      workflow 里 `npm i -g npm@latest` 解决；
   ③ **2026-09-03 后新建的 Trusted Publisher 默认只授 `npm stage publish`**——直接
      `npm publish` 报 **E403 OIDC permission denied**；须在 npmjs.com 包 Settings →
      Trusted Publisher → Edit → Allowed actions 显式勾选直接 publish（v1.29.2 已放开）。
      该模式下 CI 只能走 stage 发布 + 维护者 2FA 批准（`npm stage approve <id>`）——
      若未来想收紧安全面可主动切回 stage 模式，workflow 需同步改造。
   另注意：Trusted Publisher 新建配置有**验证时效**（npm 页面黄条提示，如 "Publish once
   before <日期>"），过期配置作废需重建；发布失败排查顺序：先看 E404（=匿名 PUT，npm 版本
   或配置缺失）还是 E403（=OIDC 身份被认但权限不足，查 Allowed actions），修 workflow 后
   tag 需删除重建指向新 HEAD（rerun 只重放原 commit 的 workflow 文件）。

## 发布 checklist

0. **CI 必须绿（2026-12-11 起，硬关卡）**——HEAD commit 的 `check` workflow 必须 success
   （`gh run list --limit 1` 看 HEAD；历史 commit 的红灯不追溯）：v1.25.1 曾在 CI 连红
   48 天期间发布，期间冒烟/E2E 门禁实际为零。修复红灯比解释为什么没测住便宜得多。
1. 改代码：只改 `src/{host,client}/*.js`（手写 ESM 真源，2026-10 模块化反转起取代旧 dynamic/ 直改），然后 `npm run generate` 重新生成四形态
2. 动态模式自测（cordis define/run + 浏览器）
3. `npm run check`（**发版人本地 strict 数据关**——CI 数据中心出口 IP 恒被雪球拦截，tag CI 只验证结构关卡 1-5/7 + 离线套件；赶时间可先 `check:fast`，但发版前必须在未被风控拦截的网络跑一次全量）
4. 版本号 + changelog（`CHANGELOG.md`）→ commit → push；确认 HEAD CI success（`gh run list --limit 1`）
5. tag 即发布（trusted publishing，2026-12-23 起）：`git tag -a v<X.Y.Z> -m "v<X.Y.Z> — <标题>" && git push --tags`
   → `publish.yml` 自动跑 check:fast + 版本一致性校验后 `npm publish`（OIDC，无 token，自动 provenance）。
   失败排障见上文「Trusted publishing 三个坑」（E404=匿名 PUT 查 npm 版本/配置，E403=权限查
   Allowed actions）；修 workflow 后须**删 tag 重建指向新 HEAD**（rerun 重放的是原 commit 的
   workflow 文件），再 `gh run rerun` 或重推 tag。
   旧的手动步骤 `npm publish --registry https://registry.npmjs.org` 仅在 workflow 故障时作为兜底
   （prepublishOnly 只跑 check:fast；本机默认 registry 是 npmmirror 镜像，兜底时**必须显式指定官方 registry**）
6. tag + GitHub Release（**别漏**——v1.10~v1.15.2 曾只发 npm 漏建 Release，后补 12 个）：
   ```bash
   git tag -a v<X.Y.Z> -m "v<X.Y.Z> — <标题>" && git push --tags
   gh release create v<X.Y.Z> --title "v<X.Y.Z> — <标题>" --notes "<从 changelog 提取>"
   ```
   注意：tag 已存在时 `gh release create` **不要**再传 `--target`（会 422），直接用 tag。
7. （仅首次）确认 `package.json` 含 `repository` 字段——npm 包 ↔ GitHub 仓库的关联依据，
   插件市场（dsh-market 1.15.0+）靠它自动采集下载量排序；已随 v1.15.2 补齐
