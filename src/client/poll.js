// qa 兼容的共享行情轮询层工厂（原 makeIndexPoll：面板/徽章/指数条三组件合一）。
// P3（2026-12-11）扩展：
//   - 动态符号表：deps.getSymbols() 每次拉取时求值（指数 ∪ 自选，随面板开合增减）；
//     仍支持静态 deps.symbols（qa 兼容）。
//   - 分片：单请求最多 chunkSize（默认 40）只，多片并发、结果去重拼接。
//   - 休市节流：status 非 5/6（且非 null=未知）时，两次拉取至少间隔 closedGapMs
//     （默认 60s）——开市节拍不变，休市上游请求降为 1/3。
//   - trigger()：订阅方数据集变化（加删自选/打开面板）时立即拉一轮，不等下一 tick。
// 依赖全注入（call/interval/hidden/now/listenVis）；qa/client-pure.mjs 直接 import 直测。

export function makeIndexPoll(deps) {
  const doCall = deps.call
  const interval = deps.interval
  const hidden = deps.hidden
  const now = deps.now || function () { return Date.now() }
  const chunkSize = deps.chunkSize || 40
  const closedGapMs = deps.closedGapMs || 60000
  const listenVis = deps.listenVis || function () { return function () { /* 无可见性源 */ } }
  const st = { subs: new Set(), timer: null, data: null, status: null, at: 0, inflight: null, visOn: false, visOff: null, closed: false, pending: false }

  function symbolsNow() {
    const s = deps.getSymbols ? deps.getSymbols() : (deps.symbols || [])
    const seen = {}
    const out = []
    for (let i = 0; i < s.length; i++) { const x = String(s[i]); if (x && !seen[x]) { seen[x] = true; out.push(x) } }
    return out
  }

  function fetch() {
    if (st.inflight) return st.inflight
    const syms = symbolsNow()
    if (!syms.length) return Promise.resolve()
    const chunks = []
    for (let i = 0; i < syms.length; i += chunkSize) chunks.push(syms.slice(i, i + chunkSize))
    st.inflight = Promise.all(chunks.map(function (c) { return doCall('quote', { symbols: c }) })).then(function (parts) {
      const list = []
      const seen = {}
      let status = null
      for (let p = 0; p < parts.length; p++) {
        const part = parts[p]
        if (!part) continue
        if (p === 0) status = part.status
        const rows = part.list || []
        for (let i = 0; i < rows.length; i++) {
          const q = rows[i]
          if (q && q.symbol && !seen[q.symbol]) { seen[q.symbol] = true; list.push(q) }
        }
      }
      st.data = list
      st.status = status
      st.at = now()
      // status null/undefined（未知，如首轮被风控）也按休市节流：未知时满速空转只会加大风控面（2026-12-15 审查 F11）
      st.closed = status !== 5 && status !== 6
      st.subs.forEach(function (fn) { try { fn(list, status) } catch (e) { /* 单个订阅者异常不殃及池 */ } })
    }).catch(function () { /* 静默：保留上次数据，下个 tick 重试 */ }).then(function () {
      st.inflight = null
      // P3：in-flight 期间的 trigger 不再静默丢弃——结算后立即补一轮（水合把自选
      // 并入符号表的时机晚于首次拉取时，否则徽章/面板自选区空窗最长 20s）
      if (st.pending) { st.pending = false; if (st.subs.size && !hidden()) fetch() }
    })
    return st.inflight
  }

  function tick() {
    if (!st.subs.size || hidden()) return
    // 休市节流：status 已知且非交易中时，间隔拉长到 closedGapMs（开市 20s 节拍不变）
    if (st.closed && st.at && now() - st.at < closedGapMs) return
    fetch()
  }

  function onVis() {
    if (!hidden() && st.subs.size && now() - st.at > 5000) fetch()
  }

  function trigger() {
    if (!st.subs.size || hidden()) return
    if (st.inflight) { st.pending = true; return }   // 在飞：标记结算后补拉（不再静默丢弃）
    fetch()
  }

  function subscribe(fn) {
    const first = st.subs.size === 0
    st.subs.add(fn)
    if (st.data) { try { fn(st.data, st.status) } catch (e) { /* ignore */ } }   // 新订阅者立即回放缓存
    if (first) {
      if (!st.at || now() - st.at > 20000) fetch()
      if (!st.timer) st.timer = interval(tick, 20000)
      if (!st.visOn) { st.visOn = true; st.visOff = listenVis(onVis) }
    }
    return function unsubscribe() {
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
  subscribe.trigger = trigger   // P3：数据集变化（加删自选/打开面板）时立即拉一轮
  return subscribe
}
