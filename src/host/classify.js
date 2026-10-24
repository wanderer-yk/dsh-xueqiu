// src/host/classify.js — 雪球错误码分类（cookie_expired / rate_limited / api）。

// ---- 错误分类：cookie_expired / rate_limited / parse / network / empty ----
export function classifyError(data) {
  if (!data || !data.error_code || data.error_code === 0) return null
  const code = String(data.error_code)
  const desc = String(data.error_description || '')
  if (code === '400016') return { kind: 'cookie_expired', code: code, desc: desc || 'Cookie 失效', retryable: true }
  if (/频繁|频率|too many|429/i.test(desc) || code === '400017') return { kind: 'rate_limited', code: code, desc: desc || '请求过于频繁', retryable: true }
  return { kind: 'api', code: code, desc: desc || ('雪球错误 ' + code), retryable: false }
}
