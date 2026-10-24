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
