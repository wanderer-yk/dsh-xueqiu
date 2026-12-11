# AGENTS.md — dsh-xueqiu 代理协作指南

## 项目要点（改代码前必读）

- **单一真源**：手写源只有 `src/host/*.js` 与 `src/client/*.js`（真 ESM，入口 `plugin.js`）。
  `src/index.js`、`src/client/index.js`、`dynamic/host.js`、`dynamic/client.js` 四个是
  `scripts/gen-static.py` 生成的安装产物，**禁止手改**——会被重新生成覆盖。
- 改完真源必须 `npm run generate`（或 `python3 scripts/gen-static.py`）重新生成产物，
  `check:fast` 的第一步就会校验 drift。
- 发布前质量关卡：`npm run check`（离线全量 + 静态冒烟）；快速版 `npm run check:fast`。
  详见 `docs/RELEASE.md`（双形态加载路径差异的三层防护，v1.7.0 事故教训）。

## 发布流程（GitHub Release + npm，实测有效路径）

> 历史教训：只发 GitHub Release 不发 npm，用户会以为没更新（v1.25.1 实况）。
> 两个渠道都要发。无 CI 自动 publish，全部手动。

1. **确认上一个 tag**：`git tag --sort=-v:refname | head -1`，看 `git log <tag>..HEAD --oneline`
   决定 bump（无 feat → patch；含 feat/大重构 → minor）。changelog 只维护
   `README.md`「📋 更新日志」与 `README.en.md`「## Changelog」两节（无独立 CHANGELOG 文件）。
   **前置硬关卡（2026-12-11 起）：HEAD 的 CI 必须绿**（`gh run list --limit 1` 应 success；
   历史 commit 的红灯不追溯）——v1.25.1 曾在 CI 连红 48 天期间发布，冒烟/E2E 门禁实际为零。
2. **提交修复/功能**，然后更新 README 两份更新日志 + `npm version x.y.z --no-git-tag-version`，
   `git commit -m "chore: release vX.Y.Z"`。
3. **附注 tag 并推送**：
   ```bash
   git tag -a vX.Y.Z -m "vX.Y.Z — 一句话主题"
   git push origin main && git push origin vX.Y.Z
   ```
4. **GitHub Release**：`gh release create vX.Y.Z --title "vX.Y.Z — 一句话主题" --notes-file <notes.md> --verify-tag`
   （notes 写临时文件，勿内联多行文本）。
5. **npm 发布**（npmjs.com 网页有 CDN 缓存，几分钟后才显示新版本，属正常）：
   ```bash
   npm publish --registry=https://registry.npmjs.org/
   ```
   - 默认 `~/.npmrc` 指向 npmmirror 镜像，**不能 publish**，必须显式 `--registry`。
   - 账号已开启 2FA（Authenticator app）：publish 时 npm 会打印一个
     `https://www.npmjs.com/auth/cli/...` URL，浏览器打开点确认即可继续。
   - 包级设置（npmjs.com 包页 → Settings）保持「Require 2FA **or** granular access token
     with bypass 2fa enabled」——不要选第一个（disallow bypass），也**不要关账号 2FA**：
     关了之后登录会话没有 2FA 身份，publish 必 403（v1.25.1 实测绕了三圈的教训）。
6. **发布后核对**（等 1–2 分钟再查）：
   ```bash
   npm view dsh-xueqiu version --registry=https://registry.npmjs.org/   # 应显示新版本
   gh release view vX.Y.Z
   ```

## 提交规范

- Conventional commits：`fix:` / `feat:` / `refactor:` / `docs:` / `fix(ci):` / `chore:`。
- 生成物（dynamic/*、src/index.js、src/client/index.js）随真源改动一并提交，保持同步。
