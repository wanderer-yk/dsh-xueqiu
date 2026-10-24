// src/client/poll.js — 指数轮询共享层工厂（面板/徽章/指数条三组件合一，上游请求降为 1/3）。
// 依赖全注入（call/interval/hidden/now/listenVis）；隐藏暂停、回前台 5s 节流、
// in-flight 去重、末订阅者停表。qa/client-pure.mjs 直接 import 直测。

// 指数轮询共享层工厂（原为模块级单例直接引用 call/ctx/document——工厂化依赖全注入，行为逐行保持）：
// deps = { call, symbols, interval(fn,ms)->stop, hidden()->bool, now()->ms, listenVis(fn)->off }
export function makeIndexPoll(deps) {
  const doCall = deps.call
  const interval = deps.interval
  const hidden = deps.hidden
  const now = deps.now || function () { return Date.now() }
  const symbols = deps.symbols || []
  const listenVis = deps.listenVis || function () { return function () { /* 无可见性源 */ } }
  const st = { subs: new Set(), timer: null, data: null, status: null, at: 0, inflight: null, visOn: false, visOff: null }
  function fetch() {
    if (st.inflight) return st.inflight
    st.inflight = doCall('quote', { symbols: symbols }).then(function (data) {
      st.data = (data && data.list) || []
      st.status = data ? data.status : null
      st.at = now()
      st.subs.forEach(function (fn) { try { fn(st.data, st.status) } catch (e) { /* 单个订阅者异常不殃及池 */ } })
    }).catch(function () { /* 静默：保留上次数据，下个 tick 重试 */ }).then(function () { st.inflight = null })
    return st.inflight
  }
  function tick() {
    if (!st.subs.size || hidden()) return
    fetch()
  }
  function vis() {
    if (!hidden() && st.subs.size && now() - st.at > 5000) fetch()
  }
  return function subscribe(fn) {
    const first = st.subs.size === 0
    st.subs.add(fn)
    if (st.data) { try { fn(st.data, st.status) } catch (e) { /* ignore */ } }   // 新订阅者立即回放缓存
    if (first) {
      if (!st.at || now() - st.at > 20000) fetch()
      if (!st.timer) st.timer = interval(tick, 20000)
      if (!st.visOn) { st.visOn = true; st.visOff = listenVis(vis) }
    }
    return function () {
      st.subs.delete(fn)
      if (!st.subs.size) {
        if (st.timer) { st.timer(); st.timer = null }
        if (st.visOn) {
          st.visOn = false
          try { if (st.visOff) { st.visOff(); st.visOff = null } } catch (e) { /* ignore */ }
        }
      }
    }
  }
}
