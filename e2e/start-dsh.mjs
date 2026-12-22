#!/usr/bin/node
// e2e dsh 实例引导（移植自 scripts/e2e-ci-boot.sh，架构参照 left0ver/dsh-file-review）。
// 由 playwright.config.mjs 的 webServer 托管生命周期：前台运行，Playwright 负责起停。
//
// 合成"已完成引导"的最小状态：
//   settings.yaml       — 跳过 onboarding + 占位 LLM provider（否则弹"添加 API Key"遮罩）
//   storages/workspace.json — 已初始化 workspace 表 + 一个 session 引用
//   sessions/<slug>/<sid>/session.jsonl.zstd — 最小合法会话（逐行 zstd，一帧一行）
//
// 产物：把带 token 的启动 URL 写到 .e2e/dsh-web-<port>.url（单次消费语义——
// 唯一一次消费留给 auth.setup.mjs 的浏览器导航，对齐 file-review 的 launch-url 机制）。
import { spawn, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const port = Number.parseInt(process.argv[2] ?? '3080', 10)
const dshBin = process.env.DSH_BIN ?? 'dsh'

// 本脚本被调用 = 即将启动全新实例。auth cookie 名按实例随机派生，任何遗留的
// storageState（上次运行/别的实例）都必然失配——auth.setup 的 existsSync 短路会
// 拿旧 cookie 撞 Connect 屏。这里删掉，让 auth.setup 走正常 token 消费路径。
// （2026-12-22 rc.4 验证时暴露：本地 12-15 的旧 auth 文件让 e2e 全线卡 Connect 屏。）
try { unlinkSync(path.join(root, 'e2e', '.auth', 'storage-state.json')) } catch {}

// 版本哨兵（fail-loud，2026-12-15）：CI/本地钉的 dsh 版本与 e2e lane 绑定——宿主升级后
// 合成引导/会话格式/token 流可能静默失效而非报错（历史上 rc.2 改鉴权语义曾整 lane 假绿）。
// 预期版本可用 DSH_EXPECTED_VERSION 覆盖；升 dsh 版本时同步改 check.yml 的安装行 + 此处。
const DSH_EXPECTED_VERSION = process.env.DSH_EXPECTED_VERSION ?? '0.3.0-rc.4'
try {
  const v = spawnSync(dshBin, ['--version'], { encoding: 'utf8' })
  const actual = String((v.stdout || '') + (v.stderr || '')).trim()
  if (v.status !== 0 || !actual.includes(DSH_EXPECTED_VERSION)) {
    console.error(`[start-dsh] dsh 版本哨兵失败：期望包含 "${DSH_EXPECTED_VERSION}"，实际 "${actual || '(无输出)'}"。` +
      `\n  宿主升级后需复核 e2e lane（合成引导/会话格式迁移链/鉴权流），或用 DSH_EXPECTED_VERSION 覆盖预期。`)
    process.exit(1)
  }
  console.log(`[start-dsh] dsh 版本哨兵通过：${actual}`)
} catch (e) {
  console.error('[start-dsh] dsh --version 执行失败：' + (e && e.message))
  process.exit(1)
}

const SID = 'session-e2e00000-0000-4000-8000-000000000001'
const WS_ID = 'e2e00000-0000-4000-8000-0000000000ws'
const dshHome = path.join(root, '.e2e', 'dsh-home')
const workspaceDir = path.join(root, '.e2e', 'workspace')
const nowIso = new Date().toISOString()

for (const dir of [dshHome, path.join(dshHome, 'sessions'), path.join(dshHome, 'storages'), workspaceDir]) {
  mkdirSync(dir, { recursive: true })
}

// 1. settings：跳过 onboarding；llm-pi-ai 占位 provider（apiKeyEnv 不存在也行）
writeFileSync(path.join(dshHome, 'settings.yaml'), `ui-onboarding:
  welcomeNoticeVersion: 2026-08-13.1
agent-presets:
  default: cordis
llm-pi-ai:
  providers:
    zai-coding-cn:
      apiKeyEnv: E2E_UNUSED_API_KEY
agent-default-model:
  provider: zai-coding-cn
  model: glm-4.7
`)

// 2. workspace 表（schema 对齐 dsh-storage-domain：createdAt/updatedAt 必填 string）
writeFileSync(path.join(dshHome, 'storages', 'workspace.json'), `${JSON.stringify({
  unit: { name: 'workspace', version: 2 },
  global: { initialized: true, workspaceIds: [WS_ID], archivedSessionIds: [] },
  tables: { workspaces: { [WS_ID]: {
    path: workspaceDir, title: 'e2e', sessionIds: [SID],
    createdAt: nowIso, updatedAt: nowIso,
  } } },
}, null, 2)}\n`)

// 3. 最小合法会话：模板含完整一轮对话（只有 session 头没有 turn 的会话不会出现在
//    侧边栏树里，conversation.input.dock 槽不渲染）。slug 规则（实测）：cwd 去首 '/'，
//    其余 '/'→'-'，两端包 '--'。DSH 逐记录写日志：每个 zstd 帧恰好一行。
const slug = `--${workspaceDir.replace(/^\//, '').replace(/\//g, '-')}--`
const sessionDir = path.join(dshHome, 'sessions', slug, SID)
mkdirSync(sessionDir, { recursive: true })
const template = readFileSync(path.join(root, 'scripts', 'e2e-session-template.jsonl'), 'utf8')
const lines = template
  .replaceAll('SESSION_ID', SID)
  .replaceAll('WORKSPACE_DIR', workspaceDir)
  .replaceAll('CREATED_AT', String(Date.now()))
  .trimEnd()
  .split('\n')
const zstdOut = path.join(sessionDir, 'session.jsonl.zstd')
writeFileSync(zstdOut, '')
for (const line of lines) {
  const r = spawnSync('zstd', ['-q', '-c'], { input: `${line}\n` })
  if (r.status !== 0) throw new Error(`zstd 失败: ${r.stderr}`)
  writeFileSync(zstdOut, r.stdout, { flag: 'a' })
}

// 4. 安装被测插件（幂等；失败不吞错误）
const pluginDir = process.env.E2E_PLUGIN_DIR ?? root
const install = spawnSync(dshBin, ['plugin', '--profile', 'web', 'add', pluginDir], {
  cwd: dshHome, env: { ...process.env, DSH_HOME: dshHome }, stdio: 'pipe', encoding: 'utf8',
})
if (install.status !== 0) {
  console.error(install.stdout, install.stderr)
  throw new Error(`dsh plugin add 失败（exit ${install.status}）`)
}

// 5. 前台启动 dsh web（webServer 托管：本进程退出 = 实例停止）
const urlFile = path.join(root, '.e2e', `dsh-web-${port}.url`)
writeFileSync(urlFile, '', { mode: 0o600 })
const child = spawn(dshBin, ['--profile', 'web', '--port', String(port), '--no-open'], {
  cwd: workspaceDir,
  env: { ...process.env, DSH_HOME: dshHome, E2E_UNUSED_API_KEY: 'e2e-dummy-key' },
  stdio: ['ignore', 'pipe', 'pipe'],
})
const logChunks = []
child.stdout.on('data', (d) => { logChunks.push(d); process.stdout.write(d) })
child.stderr.on('data', (d) => { logChunks.push(d); process.stderr.write(d) })

// 6. 就绪 + token 捕获：从启动日志抓最后一次打印的 token URL（轮换语义，末次才有效），
//    写入 launch-url 文件。不 curl 验证——token 单次消费，唯一一次留给浏览器。
const deadline = Date.now() + 120_000
while (Date.now() < deadline) {
  const log = Buffer.concat(logChunks).toString()
  const tokens = [...log.matchAll(/token=[A-Za-z0-9_-]+/g)]
  if (tokens.length > 0) {
    const url = `http://127.0.0.1:${port}/?token=${tokens.at(-1)[0].slice(6)}`
    writeFileSync(urlFile, url, { mode: 0o600 })
    console.log(`\n-- launch url 已写入 ${urlFile}`)
    break
  }
  await new Promise((r) => setTimeout(r, 500))
}
if (!existsSync(urlFile) || readFileSync(urlFile, 'utf8') === '') {
  console.error('未捕获到 launch token；日志尾部:')
  console.error(Buffer.concat(logChunks).toString().slice(-2000))
  process.exit(1)
}
// 保持前台运行直到 Playwright 发 SIGTERM
child.on('exit', () => process.exit(child.exitCode ?? 0))
