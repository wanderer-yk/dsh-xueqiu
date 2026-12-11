// QA 测试夹具：在 Node 中以受控 ctx 实例化 dynamic/host.js，不需要真实 DSH 运行时。
// 用法见 qa/unit.mjs / qa/live.mjs
import { readFileSync, mkdtempSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// 状态文件稳定目录指向临时位置：host.js 的 stateBase 探测会写 $DSH_HOME/dsh-xueqiu/，
// 测试进程绝不落到真实家目录（模块加载时设置，所有导入方生效）
if (!process.env.DSH_HOME) {
  process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'xq-qa-home-'))
}
// 离线套件固定走 curl 兜底传输：注入的 shell 是各 QA 的控制面（若放行 fetch 会打真实
// 网络且绕开全部脚本化断言）。fetch 路径由 CI 静态冒烟/E2E 真网络覆盖；传输层降级
// 逻辑用假 fetch 单测（qa/transport.mjs）
process.env.XQ_TRANSPORT = process.env.XQ_TRANSPORT || 'curl'

export function loadPlugin() {
  const src = readFileSync(new URL('../dynamic/host.js', import.meta.url), 'utf8')
  return new Function(src)() // -> { inject, apply }
}

// 静态形态加载器：import 生成的单文件 ESM（src/index.js）。
// unit.mjs --static 用它把整套单测对静态安装形态再跑一遍——动态/静态由同一批
// 模块捆绑生成，但包装形态不同（v1.7.0「动态三轮自测全绿、静态装即崩」的防线）。
// 插件对象是模块单例，但全部状态都活在 apply(ctx) 闭包内——对每个测试 ctx
// 重新 apply 即得相互隔离的实例。
export async function loadStaticPluginLoader() {
  const mod = await import('../src/index.js')
  return () => mod.default
}

// fakeShell: 可以注入脚本化响应（离线单测），或直通本机 curl（live 测试）
export function makeCtx(opts = {}) {
  const effects = []
  const injected = []
  const root = opts.root || mkdtempSync(join(tmpdir(), 'xq-qa-'))
  const files = {} // 内存文件系统（loadXxx 读到什么由用例控制）
  if (opts.files) Object.assign(files, opts.files)

  const ctx = {
    timeout(fn, ms) { const t = setTimeout(fn, ms); return () => clearTimeout(t) },
    effect(fn) { const d = fn(); effects.push(d); return d },
    inject(deps, fn) { injected.push(deps); fn(ctx) },
    get(name) {
      if (name === 'shell') return opts.shell
      if (name === 'fs') return {
        // 绝对路径（状态稳定目录）原样返回；相对路径按工作区根拼接。
        // 绝对判定兼容 Windows 盘符（C:\…）与 POSIX（/…）：mock fs 在 windows-latest 上
        // 曾因 p[0]==='/' 判否把稳定目录拼到 root 下，反斜杠路径再经 split('/') 取不到
        // basename，匿名 cookie 落盘复用四条断言全挂（CI run 40041139179 实证）
        resolve: async (p) => /^([A-Za-z]:)?[\\/]/.test(String(p)) ? p : join(root, p),
        readText: async (p) => { const f = files[String(p).split(/[\\/]/).pop()]; if (f === undefined) throw new Error('ENOENT'); return f },
        writeText: async (p, t) => { files[String(p).split(/[\\/]/).pop()] = t },
      }
      if (name === 'sandboxPolicy') return { workspaceRoot: root }
      return undefined
    },
    // 测试内省
    __files: files, __effects: effects, __injected: injected, __root: root,
  }
  return ctx
}

// 真实 shell：用本机 curl 跑，shell.resolve/run 语义对齐 DSH shell 服务。
// 平台对齐：macOS/Linux 走 /bin/bash -c；Windows 对齐 dsh-pwsh-local 执行器——
// pwsh 7 优先，缺失回退 powershell.exe(5.1)，且每条命令前置 UTF-8 编码声明
// （5.1 默认 OEM 代码页会把中文股票名变乱码；pwsh 7 默认 UTF-8 不受影响）。
// XQ_FORCE_PS51=1 强制走 5.1 回退路径（CI 验证老 Win10 用户环境）。
const IS_WIN = process.platform === 'win32'
// 与 dsh-pwsh-local ENCODING_PREAMBLE 同款
const ENCODING_PREAMBLE = "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); $OutputEncoding = [System.Text.UTF8Encoding]::new($false); "
function resolvePwshExe() {
  if (process.env.XQ_FORCE_PS51) return 'powershell.exe'
  return 'pwsh'
}
export function realShell() {
  return {
    resolve: (spec) => spec,
    // 对齐真实 DSH v24.16 ShellExecutor：只有 resolve+execute（无 run），execute 返回句柄、result() 给前台结果。
    // spawn 手动接管 stdio：异步 execFile 不支持 input 选项（静默忽略），而插件的数据
    // curl 用 -H @- 从 stdin 读 Cookie 头——stdin 不关闭就永远等 EOF（终端里跑 live 挂到
    // 超时；CI 的 step stdin 恒为 EOF 才侥幸不暴露）。真实宿主总是写完 stdin 即关，
    // 这里对齐：有 spec.stdin 就写入，随后无条件 end()。
    execute: async (spec) => ({
      result: () => new Promise((resolve) => {
        const maxBytes = spec.stdoutMaxBytes || 4 * 1024 * 1024
        const child = IS_WIN
          ? spawn(resolvePwshExe(), ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', ENCODING_PREAMBLE + spec.command])
          : spawn('/bin/bash', ['-c', spec.command])
        // 按 Buffer 收集、结束时一次性 decode：逐块 toString 会把跨 chunk 的多字节
        // UTF-8 字符（中文股票名）截成乱码——execFile 原实现无此问题，spawn 重写须对齐
        const outChunks = []
        const errChunks = []
        let outBytes = 0
        let timedOut = false
        const timer = setTimeout(() => { timedOut = true; try { child.kill('SIGKILL') } catch (e) { /* ignore */ } }, spec.timeoutMs || 15000)
        child.stdout.on('data', (d) => { if (outBytes < maxBytes) { outChunks.push(d); outBytes += d.length } })
        child.stderr.on('data', (d) => { if (errChunks.length < 16) errChunks.push(d) })
        child.on('error', (e) => {
          clearTimeout(timer)
          resolve({ exitCode: 1, stdout: { text: Buffer.concat(outChunks).toString('utf8') }, stderr: { text: String(e.message || e) } })
        })
        child.on('close', (code, signal) => {
          clearTimeout(timer)
          const exit = timedOut || (signal && code === null) ? 124 : (code === null ? 1 : code)
          resolve({ exitCode: exit, stdout: { text: Buffer.concat(outChunks).toString('utf8') }, stderr: { text: Buffer.concat(errChunks).toString('utf8') } })
        })
        try {
          if (spec.stdin != null) child.stdin.write(spec.stdin)
          child.stdin.end()
        } catch (e) { /* stdin 已关（罕见竞态）：进程仍会按 EOF 处理 */ }
      }),
    }),
  }
}

export function pluginApi(plugin, ctx) {
  // 抓 handleCall：静态分支下走 webServer，这里直接 mock harness 门面
  let handler = null
  globalThis.harness = {
    handle: (m, h) => { handler = h; return () => {} },
    registerTool: () => () => {},
    defineTool: (s) => s,
  }
  plugin.apply(ctx)
  delete globalThis.harness
  return async (action, args) => handler({ action, args: args || {} })
}
