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

0. **硬关卡：HEAD 的 CI 必须 success**（`gh run list --limit 1`），红灯禁止发版。
1. 定版本：无 feat → patch；含 feat → minor。changelog 只维护 `CHANGELOG.md`
   （2026-12-15 起从双语 README 拆出，README 只留指针）。
2. 提交改动 → `npm version x.y.z --no-git-tag-version` → commit `chore: release vX.Y.Z`
   → push main。
3. `git tag -a vX.Y.Z -m "vX.Y.Z — 一句话主题" && git push origin vX.Y.Z`，等 CI 绿。
4. GitHub Release：`gh release create vX.Y.Z --title "…" --notes-file notes.md --verify-tag`
   （notes 写临时文件，勿内联）。
5. **npm 发布由用户手动执行**（需 2FA，代理无法代办；默认 `~/.npmrc` 指向 npmmirror，
   必须显式指定官方 registry）：
   ```bash
   npm publish --registry=https://registry.npmjs.org/
   ```
6. 核对（等 1–2 分钟）：`npm view dsh-xueqiu version --registry=https://registry.npmjs.org/`。

## 提交规范

- Conventional commits：`fix:` / `feat:` / `refactor:` / `docs:` / `fix(ci):` / `chore:`。
- 生成物（dynamic/*、src/client/index.js）随真源改动一并提交；`src/index.js` 是手写再导出。

## 功能维护策略（2026-12-15 起）

- **7×24 快讯处于维护降级**：上游要求登录且 Cookie 约 3 天过期，匿名通道被拒。
  除安全修复外不投入专项维护；失效路径保证"面板明确提示"即可。不要为它扩功能。
  （对应 UI 侧失效提示已存在；发版说明里无需重复声明。）
- 更新日志只维护 `CHANGELOG.md`（2026-12-15 从双语 README 拆出）；README/README.en
  只留指向 CHANGELOG 的指针。
