// src/host/cache.js — TTL 缓存 + in-flight 去重工厂（时钟可注入，qa/cache.mjs 直测）。
// 容量 200 + 24h 清扫 + FIFO 兜底；kline 的 begin 参数按分钟取整会持续产生新 key，靠淘汰防无界泄漏。

// ---- TTL 缓存 + in-flight 去重：同一 URL 在途请求共享同一个 Promise ----
// 工厂形态（now 可注入）：qa/cache.mjs 直接 import 本模块，注入假时钟直测
// （旧实现 Date.now() 散落时，单测注释自认"伪造时间不好做"，过期路径零覆盖）。
export function makeCache(opts) {
  opts = opts || {}
  const maxKeys = opts.maxKeys || 200
  const now = opts.now || function () { return Date.now() }
  const cache = new Map()     // key -> { at, value }
  const inflight = new Map()  // key -> Promise
  function get(key, ttl) {
    const e = cache.get(key)
    if (e && ttl > 0 && now() - e.at < ttl) return e.value
    if (e && ttl > 0) cache.delete(key)   // 已过期：顺手清除（前插历史 key 零复用，不删则驻留到 FIFO 挤出）
    return undefined
  }
  // 淘汰：kline 的 begin 参数按分钟取整，每分钟产生新 URL → 新条目；不清理则无界泄漏。
  // 写入时顺手清一轮过期条目（O(n) 但 n 被上限钳住），再按容量兜底删最旧。
  function put(key, value) {
    cache.set(key, { at: now(), value: value })
    if (cache.size > maxKeys) {
      const t = now()
      for (const k of Array.from(cache.keys())) {
        const e = cache.get(k)
        // 无 TTL 元信息（各调用点 ttl 不同）：超过 24h 的条目一律可清
        if (t - e.at > 86400000) cache.delete(k)
      }
    }
    while (cache.size > maxKeys) {
      const oldest = cache.keys().next().value   // Map 保插入序，最旧在最前
      cache.delete(oldest)
    }
  }
  return {
    get: get, put: put,
    size: function () { return cache.size },
    clear: function () { cache.clear() },   // 身份切换（登录/注销/首载）全量失效；in-flight 不动（与旧实现一致）
    inflightGet: function (key) { return inflight.get(key) },
    inflightSet: function (key, p) { inflight.set(key, p) },
    inflightDelete: function (key) { inflight.delete(key) },
    inflightKeys: function () { return Array.from(inflight.keys()) },
  }
}
