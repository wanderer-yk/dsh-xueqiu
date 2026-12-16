// src/host/plugin.js — dsh-xueqiu Host 插件入口（手写真源）。
// 数据层组合：curl 传输 + cookie 播种 + 重试/缓存编排 + actions + 状态持久化 + RPC/工具注册。
// 纯逻辑拆在 sibling 模块；本文件与模块一起由 scripts/gen-static.py 捆绑生成
// dynamic/host.js（函数体形态）与 src/index.js（单文件 ESM）——勿手改生成物。
// 模块约束：import 仅限 './x.js' 单行具名；跨模块顶层不得重名（拼接后共享作用域）。

import { enc, toQuery, nz, sanitize } from './util.js'
import { makeCache } from './cache.js'
import { makeScheduler } from './scheduler.js'
import { classifyError } from './classify.js'
import { pickQuote, mapKline, mapPosts, mapKOL, mapFinance } from './normalize.js'
import { decodeJwt, cookieJar, cleanCookieInput } from './jwt.js'
import { stableStateDir, pickCloudPid } from './paths.js'
import { makeHttp } from './transport.js'

export default {
  // timer 服务提供 ctx.timeout / ctx.interval（调度闸门、看门狗、轮询全部经由它）
  inject: ['timer'],
  apply(ctx) {
    const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    const BASE = 'https://stock.xueqiu.com'
    const SITE = 'https://www.xueqiu.com'
    // 跨平台：Windows 上 DSH shell 层是 PowerShell（pwsh -Command），单引号字面量语义与 POSIX 一致；
    // 但 PS 5.1 里 curl 是 Invoke-WebRequest 的别名 → 显式 curl.exe（Win10+ 自带）；
    // /dev/null 在 Windows 不存在 → NUL。Cookie 值里的引号（正常不会有）剥除以防注入。
    const WIN = typeof process !== 'undefined' && process.platform === 'win32'
    const CURL = WIN ? 'curl.exe' : 'curl'
    const NULL_DEV = WIN ? 'NUL' : '/dev/null'
    // 客户端 call() 超时预算 25s（见 attemptChain 处注释与 scheduler.js 头注释）：
    // fetch 失败后 shell 兜底按"剩余预算"给 timeoutMs，不再全额 15s
    const CLIENT_BUDGET_MS = 25000
    // 测试时钟接缝（qa 专属，生产不设 env 恒默认值）：退避基数与预播种等待预算
    const BACKOFF_BASE_MS = Number(process.env.XQ_BACKOFF_BASE_MS) || 2000
    const SEED_WAIT_MS = Number(process.env.XQ_SEED_WAIT_MS) || 20000
    const DEFAULT_WATCHLIST = ['SH600519', 'SZ300750', 'SZ002594', 'SH601318', '00700', 'AAPL']

    const state = { cookie: '' }
    // P2 传输分发（2026-12-11）：进程内 fetch 优先（连接复用，DSH 代理策略自动继承），
    // shell+curl 兜底。降级策略见 src/host/transport.js 头注释。
    const http = makeHttp({
      timeoutFn: function (fn, ms) { ctx.timeout(fn, ms) },
      fetchImpl: (typeof fetch !== 'undefined') ? fetch : null,
      userAgent: UA
    })
    let watchlist = null
    let uiState = null
    // 可选登录态：粘贴浏览器 Cookie 后启用（云端自选股）。null = 匿名模式
    let login = null
    // 登录态降级记忆（M6，2026-12-15）：Cookie 被上游判 400016 失效后的冷却窗。
    // 旧行为无跨请求记忆：冷却期内每个请求都先带登录 cookie 烧一次 400016 再匿名重试，
    // 双倍上游请求且加大风控面。login.save 写入新 cookie 时重置。
    const LOGIN_INVALID_COOLDOWN_MS = 300000
    let loginInvalidUntil = 0
    let cloudPid = null   // 默认自选组合 pid（首次云端操作时探测并缓存）

    // ---- debug 环形事件（P3）：低频关键事件留痕，debug RPC 可查（不含任何 cookie 值）。
    // 背景：host 里大量防御性静默 catch，线上排障（如 2026-10 播种被边缘拦截）只能靠猜；
    // 50 条环形 buffer 记播种成败/重试类型/落盘失败，足够还原一次故障现场。
    const dbgRing = []
    function dbgEvent(kind, detail) {
      try {
        dbgRing.push({ at: Date.now(), kind: String(kind), detail: detail == null ? '' : String(detail) })
        while (dbgRing.length > 50) dbgRing.shift()
      } catch (e) { /* ignore */ }
    }

    // 播种失败冷却窗判定（5s）：窗内重播种必然直接返回空，重试链无意义
    function seedDown() { return !!state.seedFailedAt && Date.now() - state.seedFailedAt < 5000 }

    const cache = makeCache({ maxKeys: 200 })

    // ---- 请求调度（makeScheduler 工厂，src/host/scheduler.js）：并发 2 + 最小间隔 100ms ----
    // gate/delay 由工厂提供；debug RPC 经 stats() 观测运行态。
    const sched = makeScheduler(ctx.timeout)
    const gate = sched.gate
    const delay = sched.delay

    function getShell() { return ctx.get('shell') }

    // 兼容层：新版 DSH shell 服务移除了 run()，改为 execute(spec) 返回进程句柄，
    // 前台结果需再调 handle.result()；旧版保留 run() 时直接走原路径。
    async function runShell(shell, spec) {
      if (typeof shell.run === 'function') return shell.run(spec)
      const proc = await shell.execute(spec)
      return proc.result()
    }

    // ---- 匿名 cookie 落盘复用（P0-B）：播种成功的匿名 token 持久化到稳定目录，
    // 冷启动（进程重启/新会话）先读文件免播种。2026-10-22 实测：部分网络 IP 上
    // 两个种子 URL 均被 TencentEdgeOne 拦截（HTTP 5xx 且不发 set-cookie），活进程
    // 靠内存 cookie 存活、冷启动即死板。文件 cookie 失效（400016/waf）时走既有
    // 重播种链自愈，文件随下次播种成功覆盖（失败不删——上次的好 token 仍可能有效）。
    // 匿名 token 无账号身份，敏感度远低于登录 cookie，不额外收紧权限。
    let anonLoadTried = false
    async function loadAnonCookie() {
      if (anonLoadTried) return ''   // 一次性：读到坏文件/无文件也不反复读盘
      anonLoadTried = true
      const fs = ctx.get('fs')
      const sp = ctx.get('sandboxPolicy')
      const root = sp && sp.workspaceRoot ? sp.workspaceRoot : null
      if (!fs) return ''
      try {
        const parsed = await stateReadJson('.xueqiu-anon.json', fs, root)
        if (parsed && /xq_a_token=/.test(String(parsed.cookie || ''))) {
          state.cookie = String(parsed.cookie)
          dbgEvent('anon-cookie', 'load-from-disk')
          return state.cookie
        }
      } catch (e) { /* 无文件或损坏：走播种 */ }
      return ''
    }
    function persistAnonCookie(cookie) {
      const fs = ctx.get('fs')
      const sp = ctx.get('sandboxPolicy')
      const root = sp && sp.workspaceRoot ? sp.workspaceRoot : null
      if (!fs) return
      stateWrite('.xueqiu-anon.json', JSON.stringify({ cookie: cookie, at: Date.now() }), fs, root)
        .then(function () { dbgEvent('anon-cookie', 'persist-ok') })
        .catch(function (e) { dbgEvent('anon-cookie', 'persist-fail') })
    }

    let cookieSeeding = null
    async function ensureCookie(force) {
      if (state.cookie && !force) return state.cookie
      // 播种失败冷却：上游断网/被封时每个请求都打 2 个种子 curl 会形成风暴，失败后 5s 内直接走无 cookie 路径
      if (seedDown()) return ''
      if (cookieSeeding) {
        if (!force) return cookieSeeding // 并发去重：同一时刻只播种一次（读盘与播种共用该通道）
        // force 不搭在途播种（2026-12-15 审查 A3）：在途可能是非 force 的读盘复用路径，
        // 直接返回会拿到刚被判失效的同源旧 cookie，本轮自愈白烧——等它结算后继续走下方真正播种
        await cookieSeeding.catch(function () { /* 失败也继续：force 本就是要重试 */ })
        if (cookieSeeding) return cookieSeeding   // 等待期间另一并发 force 已创建新播种：搭车，不双播（复审 ⚠️-2）
        if (seedDown()) return ''   // 在途失败已进冷却窗：force 也尊重（防种子风暴），本轮走无 cookie 路径
      }
      const shell = getShell()
      if (!shell) return ''
      cookieSeeding = (async function () {
      // 落盘复用优先（非 force）：上个会话的好 cookie 免播种——force 意味着当前 cookie
      // 已被上游判失效，盘上那份通常同源更旧，直接走重播种
      if (!force && await loadAnonCookie()) return state.cookie
      // 播种 URL 兜底链：/hq 无 WAF 挑战、直接发全套匿名 token（PR#2）；
      // 首页 / 在部分地区会被阿里云 WAF JS 挑战接管（只发 acw_tc），作第一备选。
      // 逐个尝试，拿到 xq_a_token 即成功；全部失败返回空串走无 cookie 路径。
      // 候选 URL 扩容请先跑 node qa/probe-seed.mjs 实测（勿凭猜测加链）。
      const seedUrls = [
        'https://xueqiu.com/hq',
        'https://www.xueqiu.com/'
      ]
      // 播种请求指纹硬化：裸 curl 的头组合（无 Accept-Language/sec-fetch）易被边缘节点
      // （TencentEdgeOne）识别为非浏览器流量直接拦（HTTP 5xx 不发任何 cookie）。补齐
      // 浏览器导航请求的典型头 + --compressed 收窄指纹差异；效果对照见 qa/probe-seed.mjs。
      const SEED_HDRS = " -H 'Accept: text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'" +
        " -H 'Accept-Language: zh-CN,zh;q=0.9,en;q=0.8'" +
        " -H 'Sec-Fetch-Dest: document' -H 'Sec-Fetch-Mode: navigate' -H 'Sec-Fetch-Site: none' -H 'Sec-Fetch-User: ?1'" +
        " -H 'Upgrade-Insecure-Requests: 1'"
      // P2：进程内 fetch 播种前置（零进程开销，连接随后复用）；拿不到 token 或
      // fetchSeed 不可用（旧 Node/降级窗口）时落到下方既有 curl 播种链，行为不变。
      // 注意：此处用块内局部 seen/pairs，不碰下方 curl 链的同名变量（曾因引用
      // 后置 let 声明触发 TDZ，播种全挂——冷启动实测当场抓获）。
      if (http.canFetch()) {
        let fbSeen = {}
        let fbPairs = []
        for (let i = 0; i < seedUrls.length; i++) {
          const setCookies = await http.fetchSeed(seedUrls[i])
          if (!setCookies || !setCookies.length) continue
          fbSeen = {}
          fbPairs = []
          for (let j = 0; j < setCookies.length; j++) {
            const m = /^([^=;\s]+)=([^;]*)/.exec(String(setCookies[j]).trim())
            if (m && !fbSeen[m[1]]) { fbSeen[m[1]] = true; fbPairs.push(m[1] + '=' + m[2]) }
          }
          if (fbSeen.xq_a_token) {
            state.seedFailedAt = 0
            if (!fbSeen.u) fbPairs.push('u=' + String(Date.now()) + String(Math.floor(Math.random() * 1e6)))
            state.cookie = fbPairs.join('; ')
            persistAnonCookie(state.cookie)
            dbgEvent('seed-ok', 'via-fetch cookies=' + fbPairs.length)
            return state.cookie
          }
        }
      }
      let seen = {}
      let pairs = []
      for (let i = 0; i < seedUrls.length; i++) {
        // 单种子 8s（spec 10s）：播种在调度闸外进行、不占并发槽（见 attemptChain）；
        // 最坏 2×10s 播种 + 单次数据 curl 15s 决定链路总时长，由客户端 25s 超时兜底
        // （曾为 12s/15s：慢网下链路时长翻倍，客户端等不到自愈完成）
        const cmd = CURL + " -s -L --compressed --max-time 8 -D - -o " + NULL_DEV + " '" + seedUrls[i] + "' -H 'User-Agent: " + UA + "'" + SEED_HDRS
        const spec = shell.resolve({ command: cmd, timeoutMs: 10000, stdoutMaxBytes: 65536 })
        let res = null
        try { res = await runShell(shell, spec) } catch (e) { res = null }
        if (!res || res.exitCode !== 0) continue
        seen = {}
        pairs = []
        const lines = String(res.stdout.text || '').split('\n')
        for (let j = 0; j < lines.length; j++) {
          const m = /^set-cookie:\s*([^=;\s]+)=([^;]*)/i.exec(lines[j].trim())
          if (m && !seen[m[1]]) { seen[m[1]] = true; pairs.push(m[1] + '=' + m[2]) }
        }
        if (seen.xq_a_token) break // 拿到核心 token，播种成功
      }
      // 播种成功的唯一判据是拿到 xq_a_token；全部失败则清空 cookie，
      // 不得把仅含 u=随机 的废 cookie 写入 state（会被后续短路，永不再播种）
      if (!seen.xq_a_token) {
        state.cookie = ''
        state.seedFailedAt = Date.now()   // 记录失败时刻，供冷却窗口判断
        dbgEvent('seed-fail', 'no-token')
        return ''
      }
      state.seedFailedAt = 0
      // kline 端点要求 cookie 里存在 u=<id>；优先用种子响应里的真实 u，缺失才补随机值
      if (!seen.u) pairs.push('u=' + String(Date.now()) + String(Math.floor(Math.random() * 1e6)))
      state.cookie = pairs.join('; ')
      persistAnonCookie(state.cookie)   // 落盘供冷启动复用（尽力而为）
      dbgEvent('seed-ok', 'cookies=' + pairs.length)
      return state.cookie
      })()
      const r = cookieSeeding
      r.then(function () { cookieSeeding = null }, function () { cookieSeeding = null })
      return r
    }

    // 传输分发：解析 cookie 后按可用性选路（fetch 优先，降级窗口/强制/无 fetch 环境走 shell）。
    // cookie 的解析逻辑与登录态判定保持单一出处，两条传输拿到完全一致的 cookie。
    async function curl(url, opts) {
      opts = opts || {}
      // 登录态降级记忆（M6）：冷却窗内登录 cookie 视为不可用，直接走匿名种子 cookie
      const loginUsable = login && Date.now() >= loginInvalidUntil
      const cookie = opts.cookie !== undefined ? opts.cookie
        : (opts.anonymous || !loginUsable) ? await ensureCookie(false)
        : login.cookie
      if (http.canFetch()) {
        try {
          const t0 = Date.now()
          return await http.request(url, { method: opts.method || 'GET', body: opts.body, cookie: cookie })
        } catch (e) {
          // 非幂等 POST 不做 fetch→shell 二次重放（P0-2 修订）：fetch 超时≠请求未到达，
          // 重放可能重复写；云端自选 add 是集合语义后果趋零，但"不重放"仍是正确默认，
          // 上层按既有"失败由下次同步纠正"语义处理
          if (String(opts.method || 'GET').toUpperCase() !== 'GET') throw new Error(String((e && e.message) || e))
          // shell 兜底用剩余预算而非全额 15s：fetch 已耗最多 12s，再给 15s 会撞穿
          // 客户端 25s 预算（attemptChain 注释）/30s 看门狗
          const remain = Math.max(3000, CLIENT_BUDGET_MS - (Date.now() - t0))
          try { return await curlViaShell(url, cookie, Object.assign({}, opts, { timeoutMs: remain })) } catch (e2) { throw new Error(String((e2 && e2.message) || e2)) }
        }
      }
      return curlViaShell(url, cookie, opts)
    }

    // shell+curl 兜底路径（原 curl() 实现，cookie 改为外部解析后传入）。
    // URL 单引号转义/cookie 走 stdin 等注入防御在此层——fetch 层各有一份同语义消毒。
    async function curlViaShell(url, cookie, opts) {
      url = String(url).replace(/'/g, '%27')
      const shell = getShell()
      if (!shell) throw new Error('shell 服务不可用，无法访问雪球')
      // 兜底超时：调用方可传剩余预算（curl() 的 fetch 失败路径）；--max-time 比 spec 少 1s，
      // 让 curl 先于 shell 层超时自行结算，避免挂起请求占槽
      const timeoutMs = opts.timeoutMs || 15000
      // method 白名单（审查 M8）：URL/body/cookie 已消毒，唯独 method 此前裸拼——
      // 当前调用点均为内部常量，白名单是防未来外源输入的 1 行加固
      const method = /^(GET|POST)$/i.test(opts.method) ? String(opts.method).toUpperCase() : 'GET'
      let cmd = CURL + " -s --max-time " + Math.max(2, Math.floor((timeoutMs - 1000) / 1000)) + " -X " + method + " '" + url + "'"
      cmd += " -H 'User-Agent: " + UA + "'"
      cmd += " -H 'Referer: https://www.xueqiu.com/'"
      cmd += " -H 'Accept: application/json'"
      let stdin
      if (cookie) {
        // 登录态不进 argv（ps 可见）、不落临时文件（无删除原语）：经 stdin 以 -H @- 注入 header。
        // 剥除引号与换行——stdin 中换行即新 header 行，必须防 header 注入
        cmd += ' -H @-'
        stdin = 'Cookie: ' + String(cookie).replace(/['"\r\n]/g, '') + '\n'
      }
      if (opts.body) {
        cmd += " -H 'Content-Type: application/x-www-form-urlencoded' --data '" + String(opts.body).replace(/'/g, '%27') + "'"
      }
      const spec = shell.resolve({ command: cmd, timeoutMs: timeoutMs, stdoutMaxBytes: 4194304, stdin: stdin })
      const result = await runShell(shell, spec)
      if (result.exitCode !== 0) {
        // 不回显 stderr：bash 语法错误会把完整命令行（含内部拼接细节）透给调用方
        throw new Error('curl 失败 (' + result.exitCode + ')')
      }
      return String(result.stdout.text || '')
    }

    async function getJSON(path, params, opts) {
      opts = opts || {}
      const url = (opts.base || BASE) + path + toQuery(params || {})
      const ttl = opts.ttl || 0
      // cookie_expired 降级：登录 Cookie 失效时，公开数据改用匿名种子 Cookie 重试，
      // 避免过期登录态毒化所有匿名可用的行情接口（云端专属接口失败照常抛错）。
      let anonymous = opts.anonymous === true

      // 单次受闸尝试：只含一次 curl + 解析 + 错误分类，不含重播种/退避。
      async function attemptOnce(depth) {
        let text
        try { text = await curl(url, { cookie: opts.cookie, anonymous: anonymous }) } catch (e) { return { kind: 'network', message: e.message, retryable: depth < 1 } }
        if (!text) return { kind: 'empty', message: '雪球返回空响应（可能被风控）', retryable: true }
        let data
        try { data = JSON.parse(text) } catch (e) {
          // 返回 HTML 而非 JSON = 阿里云 WAF 挑战页（多为 cookie 未播种/失效时被拦），
          // 重新播种 cookie 可恢复，标记为可重试而非致命 parse 错误
          if (/(<!DOCTYPE|<html[\s>]|<script[\s>]|<!--)/i.test(text.slice(0, 512))) {
            return { kind: 'waf', message: '雪球返回 WAF 挑战页（cookie 种子不完整，自动重试）', retryable: true }
          }
          return { kind: 'parse', message: '响应解析失败: ' + text.slice(0, 120), retryable: false }
        }
        const cls = classifyError(data)
        if (cls) {
          // 未知错误码观测（审查 D1）：雪球若给 cookie 失效换新码，所有请求会直接报错而非自愈
          // ——dbgRing 第一时间可见，不用等用户报障
          if (cls.kind === 'api') dbgEvent('unknown-code', String(cls.code) + ' ' + String(cls.desc).slice(0, 40))
          return { kind: cls.kind, message: cls.desc, code: cls.code, retryable: cls.retryable }
        }
        // kline 陷阱：缺 u cookie 时返回 200 + 空 items 且无 column（静默失败）
        const d = data && data.data
        if (path.indexOf('/chart/kline') !== -1 && d && typeof d === 'object'
          && !Array.isArray(d.column) && String(d.items_size || '0') === '0') {
          return { kind: 'empty_kline', message: '无K线数据（检查代码是否正确，如 SH600519；大陆网络下也可能是 cookie 种子不完整）', retryable: true }
        }
        return { data: data }
      }

      // 重试编排（闸外）：退避延迟与重播种不再占用调度槽，30s 看门狗只需覆盖
      // 「单次 curl（spec 15s）+ 队列最小间隔」。旧实现把整条重试链放在一次 gate
      // 里：waf → 500ms 退避 → 重播种（最坏 2×10s）→ 重试 curl，最坏 ~50s 必然
      // 撞穿看门狗，把本可自愈的链路报成 [timeout]，重播种期间还白占一个并发槽。
      // 链路总时长上界改由客户端超时（client call() 25s）约束。
      async function attemptChain() {
        for (let depth = 0; ; depth++) {
          let err = await gate(function () { return attemptOnce(depth) })
          if (!err.kind) return err.data

          // 播种失败短路（P0-A）：种子链刚失败（冷却窗内）时，cookie_expired 的重试链只是在
          // 烧时间——重播种必然直接返回空。统一转译为不可重试的 seed_blocked，文案直接给出
          // 出路（粘贴 Cookie 登录），不再让用户看 [cookie_expired] 循环报错。
          // 仅转译"实际匿名"（未登录或已降级）的 cookie_expired：那是"缺匿名 cookie 被上游
          // 明确拒绝"的确定性信号；登录态首轮 400016 另有降级匿名重试路径（降级后的下一轮
          // 若仍 400016 且播种失败，同样落入此转译）。empty/network 等瞬时故障保留重试。
          if (err.kind === 'cookie_expired' && err.retryable && (anonymous || !login) && opts.cookie === undefined && seedDown()) {
            dbgEvent('seed-blocked', 'cookie_expired@depth' + depth)
            err = { kind: 'seed_blocked', message: '匿名 Cookie 获取失败（雪球边缘风控拦截或网络不可达）。可在面板右上「登录」粘贴浏览器 Cookie 解锁全部数据，或稍后重试', retryable: false }
          }

          if (!err.retryable || depth >= 2) {
            dbgEvent('rpc-fail', err.kind + '@depth' + depth)
            throw new Error('[' + err.kind + '] ' + err.message)
          }
          dbgEvent('retry', err.kind + '@depth' + depth)

          if (err.kind === 'cookie_expired' || err.kind === 'empty' || err.kind === 'empty_kline' || err.kind === 'waf') {
            if (err.kind === 'cookie_expired' && !anonymous && opts.cookie === undefined && login) {
              anonymous = true   // 登录 Cookie 被判失效：先降级匿名重试
              // 跨请求降级记忆（M6）：冷却窗内后续请求在 curl 层直接匿名优先，
              // 不再每请求先烧一次登录 cookie（双倍上游请求）
              loginInvalidUntil = Date.now() + LOGIN_INVALID_COOLDOWN_MS
              dbgEvent('login-invalid', 'cooldown')
            }
            if (err.kind === 'waf') {
              // 播种昂贵（2 个种子 curl，单种子 10s 上限）：只允许首轮且匿名路径触发
              // （闸外重播种不再有看门狗预算问题，限制仅为少打播种请求）；
              // 带显式 cookie/登录态的请求直接抛错不重试：重播种出的匿名 cookie 用不上
              if (depth > 0 || opts.cookie !== undefined || login) {
                throw new Error('[waf] 雪球返回 WAF 挑战页（当前请求不适用重播种，请稍后再试）')
              }
              await delay(500)   // 稍等再播种，避免连续触发风控
            }
            await ensureCookie(true)   // 重新播种 cookie 后再试（闸外，不占调度槽）
          } else if (err.kind === 'rate_limited') {
            await delay(BACKOFF_BASE_MS * (depth + 1)) // 指数退避：2s → 4s（测试接缝可压）
          } else if (err.kind === 'network') {
            await delay(500)
          }
        }
      }

      const hit = cache.get(url, ttl)
      if (hit !== undefined) return Promise.resolve(hit)
      const pending = cache.inflightGet(url)
      if (pending) return pending
      // 首次播种在闸外完成（零信任复审加固）：attemptOnce 的 curl 会惰性播种，
      // 旧路径首个请求在 gate fn 内串起「2×10s 种子 + 15s 数据 curl」=35s，超 30s 看门狗
      // 预算→假 [timeout]。匿名路径先在闸外把 cookie 备好（ensureCookie 自带并发去重，
      // cookie 就绪时同步返回零开销）；登录态/显式 cookie 请求不经此（与 curl 层判定一致）。
      // 注意 ①：预播种必须在 inflight promise 内部——放在 inflightSet 之前会撕开去重窗口，
      // 并发同 URL 请求各走一条链（stampede，unit.mjs 断言当场抓获）。
      // 注意 ②：闸外等待必须自带 race 看门狗——shell 层整体挂死时播种 promise 永不结算
      //（种子 spec 的 timeoutMs 由 shell 层执行，mock/挂死 shell 不认），无兜底则请求
      // 永久悬挂（edge.mjs 全挂 shell 用例当场抓获）。预算 = 种子链真实上界（2×10s）。
      const p = (async function () {
        // M6 冷却窗（loginInvalidUntil）路径同样预播种：此时 curl 层会走匿名惰性播种，
        // 不预播种则 gate 内「2×种子 + 数据 curl」最坏 ~45s 撞穿 30s 看门狗（假 [timeout]），
        // 与匿名路径同款暴露面（2026-12-15 复审 ⚠️-1）
        if (opts.cookie === undefined && (anonymous || !login || Date.now() < loginInvalidUntil)) {
          await new Promise(function (resolve, reject) {
            const cancel = ctx.timeout(function () {
              reject(new Error('[seed_wait] 预播种等待超时（shell 无响应），本次请求先报错，稍后自动重试'))
            }, SEED_WAIT_MS)
            ensureCookie(false).then(function (v) { try { cancel() } catch (e) { /* ignore */ } resolve(v) },
              function (e) { try { cancel() } catch (e2) { /* ignore */ } reject(e) })
          })
        }
        return attemptChain()
      })().then(function (data) {
        if (ttl > 0) cache.put(url, data)
        return data
      })
      p.then(function () { cache.inflightDelete(url) }, function () { cache.inflightDelete(url) })
      cache.inflightSet(url, p)
      return p
    }

    // ---- actions ----
    async function actQuote(args) {
      const symbols = Array.isArray(args.symbols) ? args.symbols : [String(args.symbols || '')]
      const all = symbols.filter(function (s) { return /^[A-Za-z0-9_.]+$/.test(s) })   // 工具层另有 20 上限
      const list = all.slice(0, 50)   // RPC 路径第二道闸：超量部分显式告知调用方而非静默丢弃
      if (!list.length) return { list: [], status: null, truncated: 0 }
      const data = await getJSON('/v5/stock/batch/quote.json', { symbol: list.join(',') }, { ttl: 10000 })
      const items = (data && data.data && data.data.items) || []
      const first = items[0]
      const status = first && first.market ? first.market.status_id : null
      return {
        status: nz(status),
        list: items.map(function (it) { return pickQuote(it.quote) }).filter(Boolean),
        truncated: all.length - list.length
      }
    }

    async function actQuoteDetail(args) {
      const symbol = String(args.symbol || '')
      const data = await getJSON('/v5/stock/quote.json', { symbol: symbol, extend: 'detail' }, { ttl: 15000 })
      return { quote: pickQuote(data.data && data.data.quote), market: data.data && data.data.market }
    }

    async function actKline(args) {
      // 周期白名单：上游对未知 period 返回 200+空数据（静默失败），模型手滑传 '1h' 之类
      // 会拿到空数组还以为没数据——未知周期兜底为 day
      const PERIODS = { '1m': 1, '5m': 1, '15m': 1, '30m': 1, '60m': 1, 'day': 1, 'week': 1, 'month': 1 }
      const period = PERIODS[String(args.period)] ? String(args.period) : 'day'
      const count = Math.min(Math.max(parseInt(args.count, 10) || 120, 5), 500)
      // 代码白名单：symbol 直接进 URL/shell 命令，剥除非白名单字符（含单引号）——
      // 与 actQuote 的"整串过滤"不同，这里对单值输入做逐字符纠错（批量/单值输入容错，注入防御由 curl 层兜底）
      const symbol = (String(args.symbol || '').match(/[A-Za-z0-9_.]/g) || []).join('').slice(0, 16)
      if (!symbol) return { period: null, rows: [] }   // 剥除后为空（纯非法字符/缺参）：立即空结果，不进重试链
      // begin 按分钟取整，保证 TTL 窗口内缓存 key 稳定（count 为负，返回的是最近 N 根）。
      // args.begin（毫秒时间戳，通常传当前最早一根）：取该根往前的更早历史
      let begin = Math.floor(Date.now() / 60000) * 60000
      if (isFinite(Number(args.begin)) && Number(args.begin) > 0) begin = Math.floor(Number(args.begin) / 60000) * 60000
      const data = await getJSON('/v5/stock/chart/kline.json', {
        symbol: symbol, period: period, type: 'before', begin: begin,
        count: -count, indicator: 'kline,pe,pb,ps,pcf,market_capital'
      }, { ttl: (args.begin > 0) ? 0 : (period === 'day' ? 300000 : 30000) })   // 前插 begin 几乎不重复：零复用价值，不占缓存
      // 周期回填：mapKline 只管行归一（成功/失败均为 period:null），这里补上白名单化后的
      // 真实周期——客户端工具卡片用它显示周期丸（v1.27 前恒 null，非日K卡片恒显"日K"）
      return Object.assign(mapKline(data), { period: period })
    }

    async function actMinute(args) {
      const symbol = String(args.symbol || '')
      const data = await getJSON('/v5/stock/chart/minute.json', { symbol: symbol, period: '1d' }, { ttl: 10000 })
      const d = data && data.data ? data.data : null
      if (!d || !d.items) return { last_close: null, items: [] }
      return {
        last_close: d.last_close,
        items: d.items.map(function (it) {
          return { timestamp: it.timestamp, current: it.current, avg_price: it.avg_price, percent: it.percent, volume: it.volume, high: it.high, low: it.low }
        })
      }
    }

    async function actHot(args) {
      const market = String(args.market || 'cn')
      const typeMap = { global: 10, us: 11, cn: 12, hk: 13 }
      const size = Math.min(Math.max(parseInt(args.size, 10) || 10, 1), 30)
      const data = await getJSON('/v5/stock/hot_stock/list.json', { type: typeMap[market] || 12, size: size }, { ttl: 300000 })
      const items = (data && data.data && data.data.items) || []
      return {
        list: items.map(function (it) {
          return { symbol: it.symbol, code: it.code, name: it.name, current: it.current, percent: it.percent, chg: it.chg, exchange: it.exchange, value: it.value, rank_change: it.rank_change, increment: it.increment }
        })
      }
    }

    async function actSearch(args) {
      const q = String(args.q || '')
      if (!q) return { list: [] }
      const data = await getJSON('/query/v1/suggest_stock.json', { q: q, count: Math.min(parseInt(args.count, 10) || 8, 20) }, { base: SITE, ttl: 60000 })
      const list = (data && data.data) || []
      return {
        list: list.map(function (it) {
          return { code: it.code, name: it.query || it.name, type: it.type, stock_type: it.stock_type, label: it.label }
        })
      }
    }

    async function actSearchPosts(args) {
      const q = String(args.q || '')
      if (!q) return { list: [] }
      const data = await getJSON('/query/v1/search/status.json', { q: q, count: Math.min(parseInt(args.count, 10) || 10, 30) }, { base: SITE, ttl: 120000 })
      return { list: mapPosts(data && data.list) }
    }

    async function actNews(args) {
      const count = Math.min(Math.max(parseInt(args.count, 10) || 20, 1), 50)
      // max_id 翻页游标：-1 取最新一页；传上一页最旧一条 id 继续往回翻
      const maxId = parseInt(args.max_id, 10)
      const cursor = isFinite(maxId) && maxId > 0 ? maxId : -1
      const data = await getJSON('/statuses/livenews/list.json', { since_id: -1, max_id: cursor, count: count }, { base: SITE, ttl: 120000 })
      const items = (data && data.items) || []
      return {
        items: items.map(function (it) {
          return { id: it.id, text: String(it.text || '').slice(0, 200), mark: it.mark, created_at: it.created_at, target: it.target, view_count: it.view_count, reply_count: it.reply_count }
        })
      }
    }

    async function actKOL(args) {
      const symbol = String(args.symbol || '')
      const count = Math.min(Math.max(parseInt(args.count, 10) || 8, 1), 20)
      const data = await getJSON('/recommend/user/stock_hot_user.json', { symbol: symbol, start: 0, count: count }, { base: SITE, ttl: 3600000 })
      return { list: mapKOL(data) }
    }

    async function actUser(args) {
      const userId = String(args.userId || args.id || '')
      if (!userId) return { user: null, posts: [] }
      const data = await getJSON('/statuses/user_timeline.json', { user_id: userId, page: 1, count: Math.min(parseInt(args.count, 10) || 10, 30) }, { base: SITE, ttl: 300000 })
      const statuses = (data && data.statuses) || []
      const first = statuses[0]
      return {
        user: first && first.user ? {
          id: first.user.id, screen_name: first.user.screen_name,
          followers_count: first.user.followers_count, status_count: first.user.status_count,
          verified: first.user.verified, description: first.user.description, profile: first.user.profile
        } : null,
        posts: mapPosts(statuses)
      }
    }

    async function actFinance(args) {
      const symbol = String(args.symbol || '')
      const data = await getJSON('/v5/stock/finance/cn/indicator.json', { symbol: symbol, type: 'all', is_detail: 'true', count: 4 }, { ttl: 86400000 })
      const d = data && data.data ? data.data : null
      return {
        quote_name: d ? d.quote_name : null, last_report_name: d ? d.last_report_name : null,
        list: mapFinance(d ? d.list : null)
      }
    }

    // ---- 状态文件落点：稳定目录优先，工作区回退 ----
    // 旧实现 cwd=工作区根 → 状态文件跟着 dsh web 启动目录漂移（换目录启动=换一套
    // 自选/登录/界面状态）。现在优先写 $DSH_HOME/dsh-xueqiu/（writeText 自动建目录），
    // 沙箱策略拒绝工作区外绝对路径时探测失败，透明回退旧工作区行为（零回归）。
    // 读取顺序：稳定文件 → 缺失则回读旧工作区文件（存量数据无缝迁移，首次保存落到稳定目录）。
    let stateBasePromise = null
    function stateBase(fs, root) {
      if (!stateBasePromise) {
        stateBasePromise = (async function () {
          const dir = stableStateDir()
          if (!fs || !dir) return ''
          try {
            const probe = await fs.resolve(dir + '/.write-probe', { cwd: root })
            await fs.writeText(probe, '')   // 探针不留数据（0 字节卫生）
            return dir
          } catch (e) {
            // 探测失败不永久缓存 ''：磁盘满等瞬时故障恢复后能自动回到稳定目录（读写均低频，重探代价可忽略）
            stateBasePromise = null
            return ''
          }
        })()
      }
      return stateBasePromise
    }
    // 读：稳定文件优先；稳定模式且稳定文件缺失时，回读旧工作区路径（迁移源）
    async function stateRead(name, fs, root) {
      const dir = await stateBase(fs, root)
      if (dir) {
        try { return await fs.readText(await fs.resolve(dir + '/' + name, { cwd: root })) } catch (e) { /* 试旧工作区 */ }
      }
      if (!root) return null
      try { return await fs.readText(await fs.resolve(name, { cwd: root })) } catch (e) { return null }
    }
    // 写：稳定模式写稳定目录；否则旧工作区。返回真实落点（排障暴露用）。
    // fs 服务无原子 rename 原语，writeText 中途崩溃会留下半截 JSON（下次加载静默回退默认）；
    // 主文件写成功后再写一份 .bak——读侧 parse 失败时回退 .bak，最坏丢"最后一次写"而非全部。
    async function stateWrite(name, text, fs, root) {
      const dir = await stateBase(fs, root)
      const base = dir ? dir + '/' + name : name
      const target = await fs.resolve(base, { cwd: root })
      await fs.writeText(target, text)
      try { await fs.writeText(await fs.resolve(base + '.bak', { cwd: root }), text) } catch (e) { dbgEvent('state-bak-fail', name) /* bak 尽力而为 */ }
      // 登录凭证收紧权限（尽力而为）：fs 无 chmod 原语，借 shell 执行；失败不阻塞（默认 0644 的威胁模型见 README）
      // 主文件与 .bak 一并收紧——.bak 与主文件同内容，曾以 0644 落盘成权限缺口
      if (name === '.xueqiu-login.json') {
        try {
          const sh = getShell()
          const targets = [target]
          try { targets.push(await fs.resolve(base + '.bak', { cwd: root })) } catch (e) { /* bak 未写成功时无可收紧对象 */ }
          for (let i = 0; i < targets.length; i++) {
            const pp = fs.processPath ? await fs.processPath(targets[i]) : targets[i]
            if (sh && pp) await runShell(sh, sh.resolve({ command: "chmod 600 '" + String(pp).replace(/'/g, '') + "'", timeoutMs: 5000, stdoutMaxBytes: 1024 }))
          }
        } catch (e) {
          // 权限收紧失败：文件仍受家目录 0755 约束；留痕可观测（审查 M7——原完全静默，
          // debug RPC dbgRing 可见 chmod-fail，多用户机器上的用户至少有排障入口）
          dbgEvent('chmod-fail', String((e && e.message) || e).slice(0, 60))
        }
      }
      return target
    }
    // 读 JSON：主文件 parse 失败（半截写损坏）时回退 .bak；两者皆败返回 null
    async function stateReadJson(name, fs, root) {
      const read = async function (n) {
        try { return JSON.parse(await stateRead(n, fs, root)) } catch (e) { return undefined }
      }
      const main = await read(name)
      if (main !== undefined) return main
      const bak = await read(name + '.bak')
      return bak !== undefined ? bak : null
    }

    // ---- watchlist ----
    async function loadWatchlist() {
      if (watchlist) return watchlist
      watchlist = { symbols: DEFAULT_WATCHLIST.slice() }
      const fs = ctx.get('fs')
      const sp = ctx.get('sandboxPolicy')
      const root = sp && sp.workspaceRoot ? sp.workspaceRoot : null
      if (fs) {
        try {
          const parsed = await stateReadJson('.xueqiu-watchlist.json', fs, root)
          if (parsed && Array.isArray(parsed.symbols) && parsed.symbols.length) {
            // 仅在仍是"默认占位"时采用文件值：读取在途期间的并发 add 不被旧文件覆盖
            if (watchlist.symbols.length === DEFAULT_WATCHLIST.length && watchlist.symbols.every(function (s, i) { return s === DEFAULT_WATCHLIST[i] })) {
              watchlist = { symbols: parsed.symbols.slice(0, 200), lastSyncAt: Number(parsed.lastSyncAt) || 0 }
            }
          }
        } catch (e) { /* 首次运行或无写权限时使用默认列表 */ }
      }
      return watchlist
    }

    async function saveWatchlist() {
      const fs = ctx.get('fs')
      const sp = ctx.get('sandboxPolicy')
      const root = sp && sp.workspaceRoot ? sp.workspaceRoot : null
      if (!fs) return
      try {
        await stateWrite('.xueqiu-watchlist.json', JSON.stringify(watchlist), fs, root)
      } catch (e) { /* 保持内存态 */ }
    }

    async function actWatchlistGet() {
      const wl = await loadWatchlist()
      await maybeAutoSync()   // 登录态：节流后台同步云端自选（云端为准）
      return { symbols: (watchlist || wl).symbols }
    }

    // 后台自动同步（登录态 · 云端为准的双端统一）：
    // - 节流 10 分钟（lastSyncAt 持久化在 .xueqiu-watchlist.json）
    // - 云端列表直接镜像到本地：网页端加/删都会被跟随
    // - 本地 add/remove 本就双写云端；若云端写失败，下次同步会被镜像纠正（统一语义）
    // - 静默失败：cookie 过期等异常不影响 watchlist.get 返回
    let syncInflight = false
    const SYNC_INTERVAL_MS = 10 * 60 * 1000
    // 返回 { changed, symbols }：changed=云端镜像是否改动本地；symbols=本次实际拿到的
    // 云端列表（空数组=没拿到：失败/空云端/节流跳过）。watchlist.pull 依赖 symbols
    // 判断是否需要二次确认拉取，避免旧实现"同步成功且无变化仍无条件再拉一遍"。
    async function maybeAutoSync(force) {
      const lg = await loadLogin()
      if (!lg || syncInflight) return { changed: false, symbols: [] }
      const wl = await loadWatchlist()
      const last = Number(wl.lastSyncAt) || 0
      if (!force && Date.now() - last < SYNC_INTERVAL_MS) return { changed: false, symbols: [] }
      syncInflight = true
      try {
        const cloud = await fetchCloudWatchlist()
        if (!cloud.symbols.length) {
          // 空结果不镜像（接口异常/账号无自选都不该清空本地），但必须推进 lastSyncAt——
          // 否则 cookie 半失效时节流永不生效，每次 watchlist.get 都重复打上游 2 个请求
          wl.lastSyncAt = Date.now()
          watchlist = wl
          await saveWatchlist()
          return { changed: false, symbols: [] }
        }
        const cur = wl.symbols
        const changed = cur.length !== cloud.symbols.length || cloud.symbols.some(function (s, i) { return cur[i] !== s })
        if (changed) {
          watchlist = { symbols: cloud.symbols.slice(0, 200), lastSyncAt: Date.now() }
        } else {
          wl.lastSyncAt = Date.now()
          watchlist = wl
        }
        await saveWatchlist()
        return { changed: changed, symbols: cloud.symbols }
      } catch (e) {
        // 失败同样推进 lastSyncAt：cookie 过期/断网时若节流不动，watchlist.get 每 20-30s
        // 触发一次失败链（每次 3 个上游请求），日积月累形成无效请求风暴甚至触发 IP 风控
        try {
          wl.lastSyncAt = Date.now()
          watchlist = wl
          await saveWatchlist()
        } catch (e2) { dbgEvent('sync-save-fail', String((e2 && e2.message) || e2)) /* 落盘失败不影响内存节流 */ }
        return { changed: false, symbols: [] }   // 静默：debug RPC 可观察 login/cookie 状态
      } finally {
        syncInflight = false
      }
    }

    async function actWatchlistAdd(args) {
      const symbol = String(args.symbol || '')
      if (!/^[A-Za-z0-9_.]+$/.test(symbol)) throw new Error('无效代码: ' + symbol)
      const wl = await loadWatchlist()
      if (wl.symbols.length >= 200) throw new Error('自选已达上限 200，请先删除部分代码')
      if (wl.symbols.indexOf(symbol) === -1) {
        wl.symbols.push(symbol)
        await saveWatchlist()
        cloudWatchAdd(symbol).catch(function () { /* 尽力而为：失败由下次同步纠正 */ })   // 云端添加失败不影响本地
      }
      return { symbols: wl.symbols }
    }

    async function actWatchlistRemove(args) {
      const symbol = String(args.symbol || '')
      const wl = await loadWatchlist()
      const i = wl.symbols.indexOf(symbol)
      if (i !== -1) {
        wl.symbols.splice(i, 1)
        await saveWatchlist()
        cloudWatchDelete(symbol).catch(function () { /* 尽力而为：失败由下次同步纠正 */ })   // 云端删除失败不影响本地
      }
      return { symbols: wl.symbols }
    }

    // 登录文件真实落点（稳定目录优先，见 stateBase）——排障时绝不靠猜，
    // login.status 会把这个真实路径暴露出去。
    async function loginFilePath() {
      const fs = ctx.get('fs')
      const sp = ctx.get('sandboxPolicy')
      const root = sp && sp.workspaceRoot ? sp.workspaceRoot : null
      if (!fs) return null
      try {
        const dir = await stateBase(fs, root)
        return await fs.resolve(dir ? dir + '/.xueqiu-login.json' : '.xueqiu-login.json', { cwd: root })
      } catch (e) { return null }
    }

    let revoked = false   // 注销进行中哨兵：阻止并发 loadLogin 从未覆盖的旧文件读回身份
    async function loadLogin() {
      if (revoked) return null   // 注销毫秒窗内不读盘
      if (login !== null) return login
      const fs = ctx.get('fs')
      const sp = ctx.get('sandboxPolicy')
      const root = sp && sp.workspaceRoot ? sp.workspaceRoot : null
      if (fs) {
        try {
          const parsed = await stateReadJson('.xueqiu-login.json', fs, root)
          // 仅首次赋值：stateRead 在途期间用户可能已 logout(置 null) 或 save(新 cookie)，
          // 迟到的文件内容不得覆盖更新的内存态（防"已注销又被复活"）
          if (parsed && parsed.cookie && /xq_a_token=/.test(parsed.cookie) && login === null) {
            login = parsed
            cache.clear()   // null→登录态同为身份切换：匿名期缓存不得跨身份复用（与 save/logout 对齐）
          }
        } catch (e) { /* 未登录 */ }
      }
      return login
    }

    async function saveLogin() {
      // 走 stateWrite 而非直写：登录文件是三份状态里丢失代价最高的（需重新粘贴 Cookie），
      // 必须享受与 watchlist/ui 相同的 .bak 损坏兜底
      // 写错误向上透传（不吞）：actLoginLogout 靠它触发回滚——旧实现吞错使回滚成为
      // 死代码，写盘失败时内存已清、磁盘残留旧 cookie，重启后"已注销身份复活"。
      const fs = ctx.get('fs')
      const sp = ctx.get('sandboxPolicy')
      const root = sp && sp.workspaceRoot ? sp.workspaceRoot : null
      const target = await loginFilePath()
      if (!fs || !target) return
      await stateWrite('.xueqiu-login.json', JSON.stringify(login || {}), fs, root)
    }

    async function fetchCloudWatchlist() {
      const plist = await getJSON('/v5/stock/portfolio/list.json', { system: 'true' }, {})
      const data = (plist && plist.data) || plist || {}
      const pid = pickCloudPid(data)
      if (!pid) return { pid: null, symbols: [] }
      cloudPid = pid
      const s = await getJSON('/v5/stock/portfolio/stock/list.json', { size: 200, category: 1, pid: pid }, {})
      const stocks = ((s && s.data && s.data.stocks) || (s && s.data) || [])
      const symbols = []
      for (let i = 0; i < stocks.length; i++) {
        const sym = stocks[i] && (stocks[i].stock_symbol || stocks[i].symbol)
        if (sym && symbols.indexOf(sym) === -1) symbols.push(sym)
      }
      return { pid: pid, symbols: symbols }
    }

    async function ensureCloudPid() {
      if (cloudPid) return cloudPid
      try { await fetchCloudWatchlist() } catch (e) { /* 未登录或接口变动 */ }
      return cloudPid
    }

    // 云端加/删自选（尽力而为：端点为网页端行为，失败静默回退本地）
    // 云端加/删自选（真实端点：portfolio/stock/add.json / cancel.json，POST form）
    // 写失败静默（下次云端为准同步会纠正本地），成功则双端一致
    async function cloudWatchAdd(symbol) {
      if (!login) return
      await curl(BASE + '/v5/stock/portfolio/stock/add.json', { method: 'POST', body: 'symbols=' + enc(symbol) + '&category=1' })
    }

    async function cloudWatchDelete(symbol) {
      if (!login) return
      await curl(BASE + '/v5/stock/portfolio/stock/cancel.json', { method: 'POST', body: 'symbols=' + enc(symbol) })
    }

    async function actLoginStatus() {
      const lg = await loadLogin()
      // 真实 fs.resolve 返回 {targetKey, displayPath} 对象（mock 返回字符串）：
      // 暴露给 UI 的排障字段统一取 displayPath 并 String 兜底，保证两种运行时都是可读字符串
      const resolved = await loginFilePath()
      const path = resolved == null ? null : String((resolved && typeof resolved === 'object' && resolved.displayPath) ? resolved.displayPath : resolved)
      if (!lg) return { loggedIn: false, path: path }
      // 本地 JWT 过期预检：过期则提示重登（不自动清除，等用户确认）
      let expired = false
      const jar = cookieJar(lg.cookie)
      const jwt = jar.xq_id_token ? decodeJwt(jar.xq_id_token) : null
      if (jwt && jwt.exp && Date.now() / 1000 > jwt.exp) expired = true
      // 登录文件缺 uid/screenName 字段时（旧版写入/手工编辑）回退到 JWT 解码值
      let uid = lg.uid || null
      let screenName = lg.screenName || ''
      if (jwt && !expired) {
        if (!uid) uid = jwt.uid || null
        if (!screenName) screenName = String(jwt.cn || jwt.screen_name || jwt.name || '')
      }
      return { loggedIn: !expired, expired: expired, screenName: screenName, uid: uid, path: path, savedAt: lg.savedAt || null }
    }

    async function actLoginSave(args) {
      const cookie = cleanCookieInput(args.cookie)
      if (!cookie || cookie.indexOf('xq_a_token=') === -1) {
        throw new Error('Cookie 中缺少 xq_a_token，请确认复制的是已登录雪球的完整 Cookie 请求头')
      }
      const jar = cookieJar(cookie)
      let uid = null, screenName = ''
      const jwt = jar.xq_id_token ? decodeJwt(jar.xq_id_token) : null
      if (jwt) {
        uid = jwt.uid || null
        screenName = String(jwt.cn || jwt.screen_name || jwt.name || '')
        if (jwt.exp && Date.now() / 1000 > jwt.exp) {
          throw new Error('Cookie 已过期（登录令牌有效期已过），请重新登录雪球后复制新 Cookie')
        }
      }
      // uid 只信 JWT：不再回退 jar.u——播种链的 u 是 Date.now()+随机数（设备指纹式假 id），
      // 回退会把它当用户 id 持久化并在 debug RPC 里误导排障（2026-12-15 审查修正）
      // 远端校验 + 探测默认自选组合（不走 getJSON 重试链，校验失败直接报给用户）
      const url = BASE + '/v5/stock/portfolio/list.json' + toQuery({ system: 'true' })
      let plist
      try {
        const text = await curl(url, { cookie: cookie })
        plist = JSON.parse(text)
      } catch (e) {
        throw new Error('无法访问雪球校验 Cookie: ' + String((e && e.message) || e))
      }
      const cls = classifyError(plist)
      if (cls) throw new Error('Cookie 校验失败 [' + cls.code + ']: ' + cls.desc + '（请确认浏览器处于登录状态后重新复制）')
      login = { cookie: cookie, uid: uid, screenName: screenName, savedAt: Date.now() }
      loginInvalidUntil = 0   // 新 Cookie 写入：清除失效冷却记忆（M6）
      cloudPid = null
      cache.clear()   // 身份切换：匿名期缓存的登录态专属数据（云端自选/财务字段）必须失效
      // 登录写盘失败不阻断登录（会话内仍有效，仅重启后丢失）：记事件 + 返回 persistWarning
      // 让 UI 可提示"重启后需重新登录"——静默降级会让磁盘上的旧账号 cookie 在重启后悄然复活
      let persistWarning = false
      try { await saveLogin() } catch (e) {
        persistWarning = true
        dbgEvent('login-persist-fail', String((e && e.message) || e))
      }
      // 登录成功即强制同步一次云端自选（云端为准镜像；失败不阻塞登录）
      let symbols = null
      try {
        await maybeAutoSync(true)
        symbols = (watchlist || {}).symbols
      } catch (e) { /* 云端自选拉取失败，保留本地列表 */ }
      return { loggedIn: true, screenName: screenName, uid: uid, symbols: symbols, persistWarning: persistWarning }
    }

    async function actLoginLogout() {
      // 顺序：先落盘 {} 再清内存。若先置 null，saveLogin 两次写盘完成前的毫秒窗内并发
      // loadLogin（login===null 永远重读文件）会把旧文件里的 cookie 读回内存——已注销身份复活
      // 写盘失败（磁盘满/权限）时回滚内存身份并向用户报错：磁盘旧 cookie 与内存保持一致，
      // 重启后不会"已注销又复活"（saveLogin 透传写错误，回滚路径真实可达）
      cache.clear()   // 缓存 key 不含登录维度：切换身份后旧数据（含 24h TTL 的财务）必须全量失效
      const prev = login
      login = null
      cloudPid = null
      revoked = true   // 注销哨兵：loadLogin 见此短路，杜绝读盘竞态复活
      try { await saveLogin() } catch (e) {
        // 仅当 login 仍为 null 时回滚：写盘挂起期间若并发 login.save 已切换到新身份
        // （内存=磁盘=新 cookie），回滚成 prev 会把内存掰回旧身份、与磁盘分裂
        if (login === null) {
          login = prev; revoked = false
          throw new Error('注销未完全生效（登录状态写盘失败: ' + String((e && e.message) || e) + '），请检查磁盘/权限后重试')
        }
        throw new Error('注销未完全生效（写盘期间登录态已被并发更换，现保持新登录身份；错误: ' + String((e && e.message) || e) + '）')
      }
      revoked = false
      return { loggedIn: false }
    }

    async function actWatchlistPull() {
      const lg = await loadLogin()
      if (!lg) throw new Error('未登录：请先在「账号」中粘贴 Cookie 登录')
      const r = await maybeAutoSync(true)   // 手动按钮：绕过节流强制同步（云端为准镜像）
      if (!r.symbols.length) {
        // 同步未拿到云端列表（失败/空云端/后台同步进行中）：显式重拉一次确认。
        // maybeAutoSync 已拿到列表时不再重复拉——旧实现"成功且无变化"也会白打 2 个上游请求
        const cloud = await fetchCloudWatchlist().catch(function () { return { symbols: [] } })
        if (!cloud.symbols.length) throw new Error('同步失败：无法获取云端自选（Cookie 可能已过期）')
      }
      return { symbols: (watchlist || {}).symbols || [] }
    }

    // ---- UI 状态持久化 ----
    async function loadUiState() {
      if (uiState) return uiState
      uiState = { pos: null, tab: 'market', minimized: false }
      const fs = ctx.get('fs')
      const sp = ctx.get('sandboxPolicy')
      const root = sp && sp.workspaceRoot ? sp.workspaceRoot : null
      if (fs) {
        try {
          const parsed = await stateReadJson('.xueqiu-ui-state.json', fs, root)
          if (parsed && typeof parsed === 'object') uiState = parsed
        } catch (e) { /* 默认状态 */ }
      }
      return uiState
    }

    async function saveUiState() {
      const fs = ctx.get('fs')
      const sp = ctx.get('sandboxPolicy')
      const root = sp && sp.workspaceRoot ? sp.workspaceRoot : null
      if (!fs) return
      try {
        await stateWrite('.xueqiu-ui-state.json', JSON.stringify(uiState), fs, root)
      } catch (e) { /* 保持内存态 */ }
    }

    async function actUiGet() {
      const s = await loadUiState()
      const hNum = Number(s.dockH)
      const validTabs = ['market', 'hot', 'search', 'news']
      return {
        // 损坏状态文件的非法 tab 一律回退（防类型穿透）
        tab: (typeof s.tab === 'string' && validTabs.indexOf(s.tab) >= 0) ? s.tab : 'market',
        // v1.22.8 引入回归：open 字段曾被上一行的行尾注释吞掉，导致客户端刷新后不恢复面板开合状态
        open: s.open !== false,
        dockH: (s.dockH !== undefined && isFinite(hNum) && hNum >= 160 && hNum <= 1200) ? hNum : null,
        badgeW: (s.badgeW !== undefined && isFinite(Number(s.badgeW)) && Number(s.badgeW) >= 120 && Number(s.badgeW) <= 480) ? Number(s.badgeW) : null,
        badgePos: (s.badgePos && isFinite(Number(s.badgePos.x)) && isFinite(Number(s.badgePos.y)))
          ? { x: Number(s.badgePos.x), y: Number(s.badgePos.y) } : null
      }
    }

    async function actUiSet(args) {
      const s = await loadUiState()
      if (args.tab !== undefined) s.tab = String(args.tab)
      if (args.open !== undefined) s.open = !!args.open
      if (args.badgePos && typeof args.badgePos === 'object' && isFinite(Number(args.badgePos.x)) && isFinite(Number(args.badgePos.y))) {
        s.badgePos = { x: Number(args.badgePos.x), y: Number(args.badgePos.y) }
      }
      // null = 显式复位（客户端"双击复位/默认高度"会发送 null）；
      // 不能走 Number(null)=0 的钳制路径，否则复位被写成了下限值(120/160)
      if (args.dockH !== undefined) {
        if (args.dockH === null) { s.dockH = null }
        else {
          const dh = Number(args.dockH)
          if (isFinite(dh)) s.dockH = Math.min(Math.max(dh, 160), 1200)
        }
      }
      if (args.badgeW !== undefined) {
        if (args.badgeW === null) { s.badgeW = null }
        else {
          const bw = Number(args.badgeW)
          if (isFinite(bw)) s.badgeW = Math.min(Math.max(bw, 120), 480)
        }
      }
      await saveUiState()
      return { ok: true }
    }

    // ---- RPC dispatch ----
    const dispatch = {
      quote: actQuote, quoteDetail: actQuoteDetail, kline: actKline, minute: actMinute,
      hot: actHot, search: actSearch, searchPosts: actSearchPosts, news: actNews,
      kol: actKOL, user: actUser, finance: actFinance,
      'watchlist.get': actWatchlistGet, 'watchlist.add': actWatchlistAdd, 'watchlist.remove': actWatchlistRemove,
      'watchlist.pull': actWatchlistPull,
      'login.status': actLoginStatus, 'login.save': actLoginSave, 'login.logout': actLoginLogout,
      'ui.get': actUiGet, 'ui.set': actUiSet,
      debug: async function () {
        const st = sched.stats()
        return { running: st.running, waiters: st.waiters, inflight: cache.inflightKeys(), cacheKeys: cache.size(), cookie: state.cookie ? 'set' : 'none', login: login ? ('uid=' + (login.uid || '?')) : 'anonymous', transport: http.state(), events: dbgRing.slice() }
      }
    }

    async function handleCall (req) {
      const reqObj = (req && typeof req === 'object') ? req : {}
      const action = reqObj.action
      const args = reqObj.args || {}
      // hasOwnProperty 检查：action 传 'constructor'/'toString' 等 Object.prototype 键时
      // 旧写法 if (!dispatch[action]) 会命中原型上的真值函数，未知操作契约被绕过
      if (!Object.prototype.hasOwnProperty.call(dispatch, action) || typeof dispatch[action] !== 'function') {
        return { ok: false, error: '未知操作: ' + action }
      }
      try {
        const data = await dispatch[action](args)
        return { ok: true, data: sanitize(data) }
      } catch (e) {
        return { ok: false, error: String((e && e.message) || e) }
      }
    }

    // 动态插件运行时提供 harness 门面；静态安装（bundle layer）没有，
    // 改走 webServer 前缀路由，client 用同源 fetch 调 /xq-rpc。
    if (typeof harness !== 'undefined') {
      ctx.effect(function () {
        return harness.handle('xq.call', handleCall)
      })
    } else {
      ctx.inject(['webServer'], function (webCtx) {
        webCtx.effect(function () {
          return webCtx.webServer.register({
          kind: 'prefix',
          path: '/xq-rpc',
          handler: async function (req, res) {
            // 同源栅栏：Host 头必须是回环，Origin 必须存在且同源（防 DNS rebinding/CSRF/无 Origin 的跨进程直调）
            const hostHeader = String(req.headers.host || '')
            const origin = req.headers.origin ? String(req.headers.origin) : ''
            // 端口剥离：要求冒号前存在非冒号字符——裸 IPv6 '::1' 不会被误剥末尾 ':1'（曾致白名单死代码）
            const hostAuth = hostHeader.replace(/^(.*[^:]):\d+$/, '$1')
            const loopback = hostAuth === '127.0.0.1' || hostAuth === 'localhost' || hostAuth === '[::1]' || hostAuth === '::1'
            if (!loopback) { res.writeHead(403); res.end('forbidden'); return }
            // 浏览器对（哪怕同源的）POST fetch 必带 Origin；无 Origin 一律拒绝（curl/本机进程裸调）。
            // 例外：桌面 App（dsh-app://app → forwardWebRequest 回环转发）会抹掉 Origin/Referer/Sec-Fetch-Site，
            // 只留 Host 和 Sec-Fetch-Mode: cors。该签名浏览器跨站请求无法伪造（跨站 POST 必带 Origin），单独放行。
            const referer = req.headers.referer ? String(req.headers.referer) : ''
            const fetchMode = req.headers['sec-fetch-mode'] ? String(req.headers['sec-fetch-mode']) : ''
            const fetchSite = req.headers['sec-fetch-site'] ? String(req.headers['sec-fetch-site']) : ''
            const desktopForwarded = !origin && !referer && !fetchSite && fetchMode === 'cors'
            if (!desktopForwarded && (!origin || (origin !== 'http://' + hostHeader && origin !== 'https://' + hostHeader))) {
              res.writeHead(403); res.end('forbidden'); return
            }
            const chunks = []
            let received = 0
            for await (const c of req) {
              received += c.length
              if (received > 1048576) { res.writeHead(413); res.end('payload too large'); return }   // 1MB 上限：防失控本地进程 OOM
              chunks.push(c)
            }
            let body = {}
            try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') } catch (e) { body = {} }
            const result = await handleCall(body)
            const text = JSON.stringify(result)
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
            res.end(text)
          }
          })
        })
      })
    }

    // ---- Agent 工具（一期 6 个）：模型在对话中直接查询雪球数据 ----
    // 输出统一为 JSON 字符串（对齐 dsh-us-stocks 的 jsonOutput 模式，schema 简单、渲染即文本）。
    function xqToolOutput() {
      return {
        schema: { type: 'string' },
        render: function (_args, value) { return [{ type: 'text', text: String(value) }] }
      }
    }
    function xqIso(ms) {
      // null/undefined/'' 必须在 Number() 之前拦下：Number(null)===0 会把缺时间戳
      // 渲染成 '1970-01-01 08:00:00'（快讯缺 created_at 时的假时间）
      if (ms === null || ms === undefined || ms === '') return null
      // 本地时区格式化（toISOString 是 UTC，中文环境会差 8 小时）
      const d = new Date(Number(ms))
      if (isNaN(d.getTime())) return null
      const p = function (n) { return (n < 10 ? '0' : '') + n }
      return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds())
    }

    const XQ_AGENT_TOOLS = [
      {
        name: 'xueqiu_quote',
        description: '获取股票/指数/ETF 实时行情快照（A股/港股/美股）。\n\n何时用：用户问某只"现在多少钱/涨跌多少/市值/成交多少"，或多只对比、算持仓市值。\n\n输入：symbols 逗号分隔，一次最多 20 只，如 "SH600519,00700,AAPL"。用户只说中文名时先用 xueqiu_search 查代码。\n\n输出：每只含 symbol、name、current、percent、chg、open/high/low、last_close、volume（单位为股，A股 1手=100股）、amount、market_capital、turnover_rate。',
        parameters: {
          type: 'object',
          properties: {
            symbols: { type: 'string', description: '雪球代码，逗号分隔，如 "SH600519,00700,AAPL"' }
          },
          required: ['symbols'],
          additionalProperties: true
        },
        output: xqToolOutput(),
        timeoutMs: 30000,
        async execute(args) {
          const list = String(args.symbols || '').split(',').map(function (s) { return s.trim() }).filter(Boolean).slice(0, 20)
          const r = await actQuote({ symbols: list })
          const rows = (r.list || []).map(function (q) {
            return {
              symbol: q.symbol, name: q.name, current: q.current, percent: q.percent, chg: q.chg,
              open: q.open, last_close: q.last_close, high: q.high, low: q.low,
              volume: q.volume, amount: q.amount, market_capital: q.market_capital, turnover_rate: q.turnover_rate
            }
          })
          return JSON.stringify({ status: r.status, count: rows.length, list: rows })
        }
      },
      {
        name: 'xueqiu_kline',
        description: '历史K线（OHLCV + 涨跌幅）。趋势/涨跌/最高最低/均线这类问题直接引用返回的 summary——host 已算好，不要自行重算；需要逐根明细才看 rows。\n\n输入：symbol 为单只雪球代码（如 SH600519）；period 可选 1m/5m/15m/30m/60m/day/week/month（默认 day）；count 5–250 根（默认 60）。\n\n输出：summary（区间起止/区间涨跌%/最高/最低/MA5·10·20·60/日涨跌标准差/均量）+ rows[]（time 本地时区、open/high/low/close、volume 单位为股，A股 1手=100股、percent，按时间升序）。',
        parameters: {
          type: 'object',
          properties: {
            symbol: { type: 'string', description: '雪球代码，如 SH600519' },
            period: { type: 'string', enum: ['1m', '5m', '15m', '30m', '60m', 'day', 'week', 'month'], description: 'K线周期，默认 day' },
            count: { type: 'number', description: '返回根数 5–250，默认 60' }
          },
          required: ['symbol'],
          additionalProperties: true
        },
        output: xqToolOutput(),
        timeoutMs: 30000,
        async execute(args) {
          const r = await actKline({
            symbol: String(args.symbol || ''),
            period: String(args.period || 'day'),
            count: Math.min(Math.max(parseInt(args.count, 10) || 60, 5), 250)
          })
          const rows = (r.rows || []).map(function (k) {
            return { time: xqIso(k.timestamp), open: k.open, high: k.high, low: k.low, close: k.close, volume: k.volume, percent: k.percent }
          })
          if (!rows.length) return JSON.stringify({ error: '无K线数据（检查代码是否正确，如 SH600519）' })
          // host 预计算摘要：模型最高频的"涨了多少/最高最低/均线/波动"直接引用，省 token 且消除心算误差
          const close = rows.map(function (k) { return Number(k.close) })
          const pct = rows.map(function (k) { return Number(k.percent) }).filter(function (x) { return isFinite(x) })
          const last = rows[rows.length - 1]
          const ma = function (n) {
            const c = close.slice(-n)
            return c.length ? +(c.reduce(function (a, b) { return a + b }, 0) / c.length).toFixed(2) : null
          }
          const mean = pct.length ? pct.reduce(function (a, b) { return a + b }, 0) / pct.length : 0
          const std = pct.length > 1 ? Math.sqrt(pct.reduce(function (a, b) { return a + (b - mean) * (b - mean) }, 0) / pct.length) : 0
          let hi = rows[0], lo = rows[0]
          for (let i = 1; i < rows.length; i++) {
            if (Number(rows[i].high) > Number(hi.high)) hi = rows[i]
            if (Number(rows[i].low) < Number(lo.low)) lo = rows[i]
          }
          const vol = rows.map(function (k) { return Number(k.volume) }).filter(function (x) { return isFinite(x) })
          const first = rows[0]
          const chg = Number(first.close) ? (Number(last.close) - Number(first.close)) / Number(first.close) * 100 : null
          const summary = {
            range: first.time.slice(0, 10) + '~' + last.time.slice(0, 10),
            bars: rows.length,
            chg_pct: chg === null ? null : +chg.toFixed(2),
            last_close: last.close,
            highest: { time: hi.time.slice(0, 10), price: Number(hi.high) },
            lowest: { time: lo.time.slice(0, 10), price: Number(lo.low) },
            ma5: ma(5), ma10: ma(10), ma20: ma(20), ma60: ma(60),
            pct_std: +std.toFixed(2),
            avg_volume: vol.length ? Math.round(vol.reduce(function (a, b) { return a + b }, 0) / vol.length) : null
          }
          return JSON.stringify({ symbol: String(args.symbol || ''), period: String(args.period || 'day'), summary: summary, rows: rows })
        }
      },
      {
        name: 'xueqiu_search',
        description: '按名称/代码搜索雪球证券，把股票名解析为雪球代码（注意：拼音不支持，中文或代码有效）。\n\n何时用：用户提到股票中文名（"茅台"、"腾讯"）或代码（"600519"）而不确定雪球代码时，先调本工具再调 xueqiu_quote / xueqiu_kline。支持A股/港股/美股/指数/ETF。\n\n输入：q 为中文股票名或代码。\n\n输出：候选列表（code+name），按相关度排序；同名/近似名多只时取第一条或并列让用户确认。',
        parameters: {
          type: 'object',
          properties: {
            q: { type: 'string', description: '搜索词：中文名、拼音、代码或 ticker' }
          },
          required: ['q'],
          additionalProperties: true
        },
        output: xqToolOutput(),
        timeoutMs: 30000,
        async execute(args) {
          const r = await actSearch({ q: String(args.q || ''), count: 10 })
          return JSON.stringify({ count: (r.list || []).length, list: r.list || [] })
        }
      },
      {
        name: 'xueqiu_hot',
        description: '获取雪球热门股票榜（按社区讨论热度排名，非涨幅榜）。\n\n何时使用：用户问"今天什么股票最火"、"大家在讨论什么股票"、"雪球热榜"，或想了解当前市场关注度集中在哪里时。\n\n输入：market 可选 cn（A股，默认）/ hk（港股）/ us（美股）/ global（全球）；size 1–30 条（默认 10）。\n\n输出：每条含 symbol、name、current、percent、rank_change（排名变化，正数=热度上升）。注意这是热度榜：下跌的股票讨论激烈也会上榜。',
        parameters: {
          type: 'object',
          properties: {
            market: { type: 'string', enum: ['cn', 'hk', 'us', 'global'], description: '市场，默认 cn' },
            size: { type: 'number', description: '返回条数 1–30，默认 10' }
          },
          required: [],
          additionalProperties: true
        },
        output: xqToolOutput(),
        timeoutMs: 30000,
        async execute(args) {
          const r = await actHot({
            market: String(args.market || 'cn'),
            size: Math.min(Math.max(parseInt(args.size, 10) || 10, 1), 30)
          })
          const rows = (r.list || []).map(function (h) {
            return { symbol: h.symbol, name: h.name, current: h.current, percent: h.percent, rank_change: h.rank_change }
          })
          return JSON.stringify({ market: String(args.market || 'cn'), count: rows.length, list: rows })
        }
      },
      {
        name: 'xueqiu_news',
        description: '雪球 7×24 快讯流。注意：上游要求登录，匿名调用会返回 loginRequired 提示（面板已登录 Cookie 时可用）。\n\n输入：count 1–30（默认 15）；max_id 为翻页游标（传上一页返回的 oldest_id 看更早）。\n\n输出：items[]（time/mark 重要标记/text，按时间降序）；未登录返回 {loginRequired:true, error} 引导文案，不是故障。',
        parameters: {
          type: 'object',
          properties: {
            count: { type: 'number', description: '返回条数 1–30，默认 15' },
            max_id: { type: 'number', description: '翻页游标：上一页最旧一条的 id' }
          },
          required: [],
          additionalProperties: true
        },
        output: xqToolOutput(),
        timeoutMs: 30000,
        async execute(args) {
          // 上游固定每页 ~10 条且忽略 count 参数：请求多于 10 条时用 max_id 自动翻页补足
          const want = Math.min(Math.max(parseInt(args.count, 10) || 15, 1), 30)
          const rows = []
          let cursor = args.max_id
          try {
            for (let page = 0; page < 3 && rows.length < want; page++) {
              const r = await actNews({ count: 30, max_id: cursor })
              const items = r.items || []
              if (!items.length) break
              for (let i = 0; i < items.length && rows.length < want; i++) {
                const n = items[i]
                rows.push({ id: n.id, time: xqIso(n.created_at), mark: n.mark, text: String(n.text || '').slice(0, 160) })
              }
              cursor = items[items.length - 1].id
            }
          } catch (e) {
            const msg = String((e && e.message) || e)
            // 上游 2026-12 起对快讯接口拒绝匿名访问（10022）：给模型明确的出路而非裸错误
            if (/login_required/.test(msg)) {
              return JSON.stringify({ loginRequired: true, count: 0, items: [], error: '7×24 快讯需要登录雪球账号（面板右上「登录」粘贴 Cookie 后可用），匿名访问被上游拒绝' })
            }
            throw new Error(msg)
          }
          return JSON.stringify({ count: rows.length, oldest_id: rows.length ? rows[rows.length - 1].id : null, items: rows })
        }
      },
      {
        name: 'xueqiu_kol',
        description: '查询某只股票在雪球社区讨论最热的投资大V（KOL），了解聪明钱的关注面。\n\n何时使用：用户问"XX有哪些大V在关注"、"雪球上谁在讨论XX"，或想从社区视角评估一只股票的关注质量时。\n\n输入：symbol 为雪球代码（如 SH600519，不确定就用 xueqiu_search 查）；count 1–10 条（默认 8）。\n\n输出：KOL 列表，每条含 screen_name（昵称）、followers_count（粉丝数）、verified（是否认证）、description（简介）。',
        parameters: {
          type: 'object',
          properties: {
            symbol: { type: 'string', description: '雪球代码，如 SH600519' },
            count: { type: 'number', description: '返回条数 1–10，默认 8' }
          },
          required: ['symbol'],
          additionalProperties: true
        },
        output: xqToolOutput(),
        timeoutMs: 30000,
        async execute(args) {
          const r = await actKOL({
            symbol: String(args.symbol || ''),
            count: Math.min(Math.max(parseInt(args.count, 10) || 8, 1), 10)
          })
          const rows = (r.list || []).map(function (u) {
            return { screen_name: u.screen_name, followers_count: u.followers_count, verified: !!u.verified, description: String(u.description || '').slice(0, 80) }
          })
          return JSON.stringify({ symbol: String(args.symbol || ''), count: rows.length, list: rows })
        }
      }
    ]

    // 注册：动态环境走 harness 门面（defineTool 会做标记+校验）；
    // 静态 bundle 层没有 harness，参数已是 JSON Schema 根，直接注册 plain 对象
    // （tools 服务在静态路径无 defineTool 守卫），用 inject 等服务就绪。
    // 统一包装 execute：args 为 null/undefined 时兜底 {}（工具层直解引用会抛 TypeError）
    function wrapToolSpec(spec) {
      const raw = spec.execute
      if (!raw) return spec
      return Object.assign({}, spec, { execute: function (args) { return raw.call(this, args || {}) } })
    }
    if (typeof harness !== 'undefined') {
      for (let i = 0; i < XQ_AGENT_TOOLS.length; i++) {
        const spec = XQ_AGENT_TOOLS[i]
        ctx.effect(function () {
          return harness.registerTool(ctx, harness.defineTool(wrapToolSpec(spec)))
        })
      }
    } else {
      ctx.inject(['tools'], function (toolsCtx) {
        for (let i = 0; i < XQ_AGENT_TOOLS.length; i++) {
          const spec = XQ_AGENT_TOOLS[i]
          toolsCtx.effect(function () {
            return toolsCtx.tools.register(wrapToolSpec(spec))
          })
        }
      })
    }
  }
}

