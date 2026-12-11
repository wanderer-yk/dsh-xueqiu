// src/host/classify.js — 雪球错误码分类（cookie_expired / rate_limited / api）。

// ---- 错误分类：cookie_expired / rate_limited / parse / network / empty ----
export function classifyError(data) {
  if (!data || !data.error_code || data.error_code === 0) return null
  const code = String(data.error_code)
  const desc = String(data.error_description || '')
  if (code === '400016') return { kind: 'cookie_expired', code: code, desc: desc || 'Cookie 失效', retryable: true }
  // 10022 = 上游对登录态接口（7×24 快讯等）的匿名拒绝：不可重试，重试链只会白烧请求
  if (code === '10022') return { kind: 'login_required', code: code, desc: desc || '该接口需要登录雪球账号', retryable: false }
  if (/频繁|频率|too many|429/i.test(desc) || code === '400017') return { kind: 'rate_limited', code: code, desc: desc || '请求过于频繁', retryable: true }
  return { kind: 'api', code: code, desc: desc || ('雪球错误 ' + code), retryable: false }
}
