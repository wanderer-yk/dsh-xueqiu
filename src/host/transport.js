// src/host/transport.js — 进程内 HTTP 传输工厂（fetch 优先，shell+curl 兜底）。
// 动机（2026-12-11 性能复盘 P2，实测数据见 _knowledge_base 复盘报告）：
//   旧路径每个请求 spawn sh+curl，链路耗时的 ~78% 花在进程启动（~21ms）与
//   DNS/TCP/TLS 握手（~35-64ms）上；进程内 fetch 连接复用后，未命中单请求
//   107-159ms → 25-75ms，且自动继承 DSH 的进程级代理策略（dsh-http-proxy 把
//   代理装为 undici 全局 dispatcher，curl 子进程反而绕开它）。
// 兜底与降级：fetch 是兜底风险项（undici 与 curl 的 TLS 指纹在部分出口 IP 上
//   可能被上游 WAF 差别对待），因此——
//   ① 响应体疑似 WAF 挑战页（HTML）→ 立即进入 5 分钟降级窗口，窗口内全部请求
//      走 curl（本次请求由调用方重试链自然落到 curl）；
//   ② fetch 连续 3 次抛错（网络层）→ 2 分钟降级窗口；
//   ③ XQ_TRANSPORT=curl 环境变量强制走 curl（离线 QA 与排障用）。
// 依赖全注入（fetchImpl/now），qa/transport.mjs 用假 fetch 直测降级逻辑。

import { isWafHtml, sanitizeCookie } from './util.js'

// ---- 工厂：makeHttp({ fetchImpl, now, userAgent }) ----
// fetchImpl：宿主进程的全局 fetch（Node ≥18）；null = 无 fetch 环境，恒走 curl。
export function makeHttp(opts) {
  opts = opts || {}
  const now = opts.now || function () { return Date.now() }
  const fetchImpl = opts.fetchImpl || null
  const UA = opts.userAgent || ''
  let degradeUntil = 0
  let throwCount = 0

  function forceMode() {
    try {
      const m = (typeof process !== 'undefined' && process.env && process.env.XQ_TRANSPORT) || ''
      return (m === 'curl' || m === 'fetch') ? m : ''
    } catch (e) { return '' }
  }

  // 是否可用进程内 fetch：有实现、未被强制 curl、不在降级窗口
  function canFetch() {
    if (!fetchImpl) return false
    if (forceMode() === 'curl') return false
    return now() >= degradeUntil
  }

  // 单次请求：返回响应文本（含 4xx/5xx 的 JSON 错误体——错误分类在 getJSON 层）。
  // HTML 挑战页会标记降级但仍原样返回，由 getJSON 归类为 [waf] 走重播种链。
  async function request(url, o) {
    o = o || {}
    // method 白名单与 curl 路径同款（M8 防御纵深对称化；当前调用点仅 GET/POST）
    const method = /^(GET|POST)$/i.test(o.method) ? String(o.method).toUpperCase() : 'GET'
    const headers = {
      'User-Agent': UA,
      'Referer': 'https://www.xueqiu.com/',
      'Accept': 'application/json'
    }
    // 与 shell 路径同款消毒（util.sanitizeCookie 单一出处）：引号/换行剥除（换行 = 新 header 行，防 header 注入）
    if (o.cookie) headers.Cookie = sanitizeCookie(o.cookie)
    if (o.body) headers['Content-Type'] = 'application/x-www-form-urlencoded'
    const timeoutMs = o.timeoutMs || 12000
    let text = ''
    try {
      // AbortSignal.timeout 在 engines>=18 恒存在（无 fetch 环境已由 canFetch 恒走 curl）
      const res = await fetchImpl(url, { method: method, headers: headers, body: o.body || undefined, signal: AbortSignal.timeout(timeoutMs) })
      // 响应体上限与 curl 路径 stdoutMaxBytes(4MB) 对齐（审查 P2-#8：恶意/异常上游无界占内存）
      const len = Number(res.headers && res.headers.get && res.headers.get('content-length')) || 0
      if (len > 4194304) throw new Error('响应过大 (' + len + 'B)')
      text = await res.text()
    } catch (e) {
      throwCount++
      if (throwCount >= 3) degradeUntil = now() + 120000
      // 固定文案：undici 内部错误细节（IP/TLS 原文）不外泄——与 curl 路径"不回显 stderr"同款决策
      // （审查 P2-#7②；原始信息随 throwCount 进降级窗口统计，如需排障看 dbgRing 的 retry/rpc-fail）
      throw new Error('fetch 失败')
    }
    if (isWafHtml(text)) {
      degradeUntil = now() + 300000   // 5 分钟降级：疑似 TLS 指纹被 WAF 识别
      throwCount = 0
    } else {
      throwCount = 0
    }
    return text
  }

  // 匿名种子：进程内 fetch 读 set-cookie（响应头 API 需 Node ≥19 的 getSetCookie；
  // 缺失或失败返回 null，调用方落到既有 curl 播种链）。头组合与 curl 播种一致。
  // 已知差异（审查 P2-#11②，有意不修）：curl -D - 汇总每一跳的 Set-Cookie，
  // getSetCookie 只含最终响应——中间跳的 acw_tc 类 cookie fetch 播种拿不到；
  // 缓解：种子链只判 xq_a_token、缺 u 时补随机值，且首候选 /hq 无重定向。
  // （浏览器导航指纹，见 plugin.js ensureCookie 注释）。
  async function fetchSeed(url) {
    if (!fetchImpl || typeof AbortSignal === 'undefined' || !AbortSignal.timeout) return null
    try {
      const res = await fetchImpl(url, {
        headers: {
          'User-Agent': UA,
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
          'Sec-Fetch-Dest': 'document',
          'Sec-Fetch-Mode': 'navigate',
          'Sec-Fetch-Site': 'none',
          'Sec-Fetch-User': '?1',
          'Upgrade-Insecure-Requests': '1'
        },
        redirect: 'follow',
        signal: AbortSignal.timeout(8000)
      })
      if (res.headers && typeof res.headers.getSetCookie === 'function') return res.headers.getSetCookie()
      return null
    } catch (e) { return null }
  }

  return {
    canFetch: canFetch,
    request: request,
    fetchSeed: fetchSeed,
    // 观测：debug RPC 与单测用
    state: function () { return { mode: canFetch() ? 'fetch' : 'curl-fallback', degradeUntil: degradeUntil, throwCount: throwCount } }
  }
}
