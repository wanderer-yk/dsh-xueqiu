// src/host/classify.js — 雪球错误码分类（cookie_expired / rate_limited / api）。

// ---- 错误分类：cookie_expired / rate_limited / parse / network / empty ----
export function classifyError(data) {
  if (!data || !data.error_code || data.error_code === 0) return null
  const code = String(data.error_code)
  const desc = String(data.error_description || '')
  // 10022 = 上游对登录态接口（7×24 快讯等）的匿名拒绝：不可重试，重试链只会白烧请求
  //（置于 cookie 失效判定之前：登录态接口的"需登录"语义不被误翻成 Cookie 失效）
  if (code === '10022') return { kind: 'login_required', code: code, desc: desc || '该接口需要登录雪球账号', retryable: false }
  // cookie 失效归类（本文件是该判定的单一真源；host/client 侧另有两处落盘文案匹配，
  // 改动此处描述枚举时必须同步搜索「用户id无效」）：
  // 400016 = 上游标准失效码；2026-12-25 用户实证：token 被吊销/无效时云端接口返回
  // 「用户id无效」（非 400016），旧行为归为 [api] 不可重试——语义上就是登录 Cookie 失效，
  // 归入 cookie_expired 才能触发登录态降级记忆与"重新粘贴 Cookie"的用户出路文案。
  // 2026-12-25 review (a)2 补同类文案：请先登录/未登录/登录已失效/登录已过期/token错误。
  if (code === '400016' || /用户id无效|请先登录|未登录|登录已失效|登录已过期|token\s*(无效|错误|过期|失效)|cookie\s*(无效|过期|失效)/i.test(desc)) {
    return { kind: 'cookie_expired', code: code, desc: desc || 'Cookie 失效', retryable: true }
  }
  if (/频繁|频率|too many|429/i.test(desc) || code === '400017') return { kind: 'rate_limited', code: code, desc: desc || '请求过于频繁', retryable: true }
  return { kind: 'api', code: code, desc: desc || ('雪球错误 ' + code), retryable: false }
}
