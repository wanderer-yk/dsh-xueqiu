// src/host/transport.js — 进程内 HTTP 传输工厂（纯 fetch，单一路径）。
// 2026-12-23 简化：删除 shell+curl 兜底与降级窗口（原注释记载的选路/降级策略
// 已随 curl 路径一并移除）。单一传输路径意味着：
//   - 无选路：fetchImpl 缺失时请求直接失败（插件在 makeHttp 前不判可用性，
//     无 fetch 的宿主环境不再受支持）；
//   - 无降级窗：WAF 挑战页仍原样返回，由 getJSON 层归类 [waf] 走重播种链
//     （播种同样走 fetch，见 fetchSeed）——自愈语义保留，只是不再切换传输。
// 响应体上限 4MB 与超时（AbortSignal.timeout，engines>=18 恒存在）保留。
import { sanitizeCookie } from './util.js'

// ---- 工厂：makeHttp({ fetchImpl, now, userAgent }) ----
// fetchImpl：宿主进程的全局 fetch（Node ≥18）；null/缺失 = 无可用传输，request 抛错。
export function makeHttp(opts) {
  opts = opts || {}
  const fetchImpl = opts.fetchImpl || null
  const UA = opts.userAgent || ''

  // 单次请求：返回响应文本（含 4xx/5xx 的 JSON 错误体——错误分类在 getJSON 层）。
  // HTML 挑战页原样返回，由 getJSON 归类为 [waf] 走重播种链。
  async function request(url, o) {
    if (!fetchImpl) throw new Error('fetch 不可用')
    o = o || {}
    // method 白名单（防未来外源输入拼入 init.method）
    const method = /^(GET|POST)$/i.test(o.method) ? String(o.method).toUpperCase() : 'GET'
    const headers = {
      'User-Agent': UA,
      'Referer': 'https://www.xueqiu.com/',
      'Accept': 'application/json'
    }
    // 引号/换行剥除（换行 = 新 header 行，防 header 注入）——单一出处 util.sanitizeCookie
    if (o.cookie) headers.Cookie = sanitizeCookie(o.cookie)
    if (o.body) headers['Content-Type'] = 'application/x-www-form-urlencoded'
    const timeoutMs = o.timeoutMs || 12000
    let text = ''
    try {
      const res = await fetchImpl(url, { method: method, headers: headers, body: o.body || undefined, signal: AbortSignal.timeout(timeoutMs) })
      // 响应体上限 4MB：恶意/异常上游无界占内存防护
      const len = Number(res.headers && res.headers.get && res.headers.get('content-length')) || 0
      if (len > 4194304) throw new Error('响应过大 (' + len + 'B)')
      text = await res.text()
    } catch (e) {
      // 固定文案：undici 内部错误细节（IP/TLS 原文）不外泄
      // （审查 P2-#7②；排障看 dbgRing 的 retry/rpc-fail 事件）
      throw new Error('fetch 失败')
    }
    return text
  }

  // 匿名种子：进程内 fetch 读 set-cookie（响应头 API 需 Node ≥19 的 getSetCookie；
  // 缺失或失败返回 null，调用方按播种失败处理）。头组合为浏览器导航指纹。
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
    request: request,
    fetchSeed: fetchSeed,
    // 观测：debug RPC 与单测用
    state: function () { return { mode: fetchImpl ? 'fetch' : 'unavailable' } }
  }
}
