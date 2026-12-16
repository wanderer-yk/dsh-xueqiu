// src/host/util.js — 纯工具：query 拼接 / undefined→null 归一 / RPC 输出消毒。
// 手写真源；由 scripts/gen-static.py 捆绑进 dynamic/host.js 与 src/index.js，qa 可直接 import。

export function enc(s) {
  try { return encodeURIComponent(String(s)) } catch (e) { return String(s) }
}

export function toQuery(params) {
  const parts = []
  for (const k in params) {
    const v = params[k]
    if (v === undefined || v === null || v === '') continue
    parts.push(enc(k) + '=' + enc(v))
  }
  return parts.length ? '?' + parts.join('&') : ''
}

// ---- data normalizers ----
export function nz(v) { return v === undefined ? null : v }

export function sanitize(v) {
  if (v === undefined) return null
  if (v === null || typeof v !== 'object') return v
  if (Array.isArray(v)) {
    const out = []
    for (let i = 0; i < v.length; i++) out.push(sanitize(v[i]))
    return out
  }
  const out = {}
  for (const k in v) {
    if (Object.prototype.hasOwnProperty.call(v, k)) out[k] = sanitize(v[k])
  }
  return out
}

// ---- cookie 消毒单一出处（plugin.js shell 路径 / transport.js fetch 路径共用）：
// 引号与换行剥除——换行即新 header 行，防 header 注入。
export function sanitizeCookie(v) {
  return String(v).replace(/['"\r\n]/g, '')
}

// ---- WAF HTML 挑战页判定单一出处（transport.js fetch 层 / plugin.js getJSON 层共用）：
// 只看前 512 字符足够判定（挑战页特征都在文档头）。
export function isWafHtml(text) {
  return /(<!DOCTYPE|<html[\s>]|<script[\s>]|<!--)/i.test(String(text).slice(0, 512))
}

// ---- set-cookie → name=value 对解析（ensureCookie 两路播种共用）：
// lines 为待解析行数组；isSetCookieHeader=true 时剥除行首 'set-cookie:' 前缀（curl -D 裸头输出形态），
// false 时每行即一条 cookie（fetch headers.getSetCookie() 数组形态）。
// 返回 { seen, pairs }：seen 按名字去重，pairs 保序收集 'name=value'；xq_a_token 判定用 seen。
export function parseCookiePairs(lines, isSetCookieHeader) {
  const seen = {}
  const pairs = []
  for (let i = 0; i < lines.length; i++) {
    let s = String(lines[i]).trim()
    if (isSetCookieHeader) {
      const pre = /^set-cookie:\s*/i.exec(s)
      if (!pre) continue
      s = s.slice(pre[0].length)
    }
    const m = /^([^=;\s]+)=([^;]*)/.exec(s)
    if (m && !seen[m[1]]) { seen[m[1]] = true; pairs.push(m[1] + '=' + m[2]) }
  }
  return { seen: seen, pairs: pairs }
}

// ---- 整数参数钳制（parseInt + 默认值 + 上下限）：
// 与原样板 Math.min(Math.max(parseInt(v,10)||def, lo), hi) 逐语义等价——
// 注意保持 `|| def`：NaN 与 0 都回退默认值（0 视为"未传"的历史行为）。
export function clampInt(v, def, lo, hi) {
  const n = parseInt(v, 10) || def
  return Math.min(Math.max(n, lo), hi)
}
