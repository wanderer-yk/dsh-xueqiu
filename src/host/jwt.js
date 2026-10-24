// src/host/jwt.js — 登录 Cookie 解析：JWT payload 解码（uid/昵称/过期）与 cookie jar。

// ---- 可选登录：粘贴浏览器 Cookie（借鉴 xueqiu-cli 手动模式）----
// 雪球登录态 = xq_a_token(+xq_id_token/u) 两个 Cookie，本地解析 JWT 即可拿到 uid/昵称/过期时间
export function b64urlDecode(s) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
  const map = {}
  for (let i = 0; i < chars.length; i++) map[chars[i]] = i
  let bits = 0, acc = 0, out = ''
  for (let i = 0; i < s.length; i++) {
    const v = map[s[i]]
    if (v === undefined) continue
    acc = (acc << 6) | v
    bits += 6
    if (bits >= 8) {
      bits -= 8
      out += String.fromCharCode((acc >> bits) & 0xff)
    }
  }
  // UTF-8 多字节还原：先转码单元再 decode
  try { return decodeURIComponent(out.split('').map(function (c) { return '%' + ('0' + c.charCodeAt(0).toString(16)).slice(-2) }).join('')) }
  catch (e) { return out }
}

export function decodeJwt(token) {
  try {
    const parts = String(token).split('.')
    if (parts.length < 2) return null
    return JSON.parse(b64urlDecode(parts[1]))
  } catch (e) { return null }
}

export function cookieJar(cookie) {
  const jar = {}
  String(cookie || '').split(';').forEach(function (kv) {
    const i = kv.indexOf('=')
    if (i > 0) jar[kv.slice(0, i).trim()] = kv.slice(i + 1).trim()
  })
  return jar
}

export function cleanCookieInput(raw) {
  let c = String(raw || '').trim()
  if (/^cookie\s*:/i.test(c)) c = c.replace(/^cookie\s*:\s*/i, '')
  return c.replace(/[\r\n]+/g, ' ').trim()
}
