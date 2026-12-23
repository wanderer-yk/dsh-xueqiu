// QA 测试夹具：在 Node 中以受控 ctx 实例化 dynamic/host.js，不需要真实 DSH 运行时。
// 用法见 qa/unit.mjs / qa/live.mjs
//
// 网络控制面（2026-12-23 随传输简化迁移）：插件为纯 fetch 单路径传输，在 apply() 时
// 读取 globalThis.fetch。因此离线套件的注入点从「脚本化 shell」改为「脚本化 fetch」——
// makeCtx({ fetch }) 存入 ctx，pluginApi() 在 apply 前把它装到 globalThis.fetch、
// apply 后恢复。离线测试绝不落真实网络（默认装一个恒空响应的 fake，防漏网）。
import { readFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// 状态文件稳定目录指向临时位置：host.js 的 stateBase 探测会写 $DSH_HOME/dsh-xueqiu/，
// 测试进程绝不落到真实家目录（模块加载时设置，所有导入方生效）
if (!process.env.DSH_HOME) {
  process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'xq-qa-home-'))
}

// 真实 fetch 在模块加载时捕获（Node ≥18 恒存在）；live 测试经 realFetch() 取用
const REAL_FETCH = typeof fetch !== 'undefined' ? fetch : null
export function realFetch() { return REAL_FETCH }

export function loadPlugin() {
  const src = readFileSync(new URL('../dynamic/host.js', import.meta.url), 'utf8')
  return new Function(src)() // -> { inject, apply }
}

// 静态形态加载器：import 手写的 ESM 入口（src/index.js，宿主直载形态）。
// qa/host-entry.mjs 用它断言静态入口可达/形态完整（原 unit.mjs --static 全套重跑的替代防线）。
// 插件对象是模块单例，但全部状态都活在 apply(ctx) 闭包内——对每个测试 ctx
// 重新 apply 即得相互隔离的实例。
export async function loadStaticPluginLoader() {
  const mod = await import('../src/index.js')
  return () => mod.default
}

// 离线兜底：恒空响应的 fake fetch（漏装脚本化 fetch 时请求得到空文本而非打真实网络）
const BLANK_FETCH = async () => ({ text: async () => '', headers: { get: () => null, getSetCookie: () => [] } })

// fakeShell 时代已结束：opts.fetch 即传输控制面（脚本化 fetch，见 fixtures.mjs makeFakeFetch）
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
      // shell 服务仅剩 chmod 用途（登录文件权限收紧）；离线测试需要断言 chmod 时注入
      if (name === 'shell') return opts.shell
      return undefined
    },
    // 测试内省；__fetch 由 pluginApi 消费（apply 前装到 globalThis.fetch）
    __files: files, __effects: effects, __injected: injected, __root: root, __fetch: opts.fetch || null,
  }
  return ctx
}

export function pluginApi(plugin, ctx) {
  // 抓 handleCall：静态分支下走 webServer，这里直接 mock harness 门面
  let handler = null
  globalThis.harness = {
    handle: (m, h) => { handler = h; return () => {} },
    registerTool: () => () => {},
    defineTool: (s) => s,
  }
  // 传输注入：插件在 apply() 内读取 globalThis.fetch（与生产同源）。测试结束恢复，
  // 且绝不把 undefined 留在全局（typeof undefined 会漏判为「无 fetch」而非走注入）
  const prev = globalThis.fetch
  globalThis.fetch = ctx.__fetch || BLANK_FETCH
  try {
    plugin.apply(ctx)
  } finally {
    if (prev === undefined) delete globalThis.fetch
    else globalThis.fetch = prev
  }
  delete globalThis.harness
  return async (action, args) => handler({ action, args: args || {} })
}
