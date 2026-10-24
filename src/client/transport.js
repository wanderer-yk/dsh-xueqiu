// src/client/transport.js — RPC 传输接缝：动态环境 host.call / 静态环境同源 fetch /xq-rpc。
// 两条分支按运行时判定选择（typeof host 门面判定含 Function.prototype.call 守卫）。
// 超时预算：host 冷启动自愈链典型 3-8s、最坏 ~35s（种子 2×10s + 数据 curl 15s），
// 25s 覆盖绝大多数自愈链；极端慢网超时后由轮询层下一轮自然恢复。
// 传输接缝（P1-A）：动态运行时存在全局 host 门面 → host.call + race 看门狗；
// 静态 bundle 无 host → 同源 fetch /xq-rpc（AbortSignal 超时 + 老 WebView race 兜底）。
// 两分支在同一份源码里按运行时判定选择——gen-static.py 从此只做包装不做文本替换
// （旧方案每次改 call() 都要同步维护生成器里的两份函数文本，锚点漂移即失败）。
// 超时预算（P1 修订）：host 冷启动自愈链典型 3-8s（waf 重播种/种子快败），
// 最坏 ~35s（种子挂满 2×10s + 数据 curl 15s）。旧值 15s 会把典型自愈链拦腰
// 截断——用户看到 [timeout] 而 host 其实马上自愈完，seed_blocked 的可操作
// 文案也到不了用户。25s 覆盖绝大多数自愈链；极端慢网下仍超时的链路由
// 轮询层下一轮重试自然恢复（host 侧自愈完成后即成功）。
const CALL_TIMEOUT_MS = 25000

export async function call(action, args) {
  // 动态门面判定加 host.call !== Function.prototype.call：任何"恰好叫 host 的全局函数"
  // 都满足 typeof host.call === 'function'（函数必有 .call 即 Function.prototype.call），
  // 静态环境出现同名全局时会走错分支把 RPC 发进垃圾调用。真门面的 .call 是自有方法。
  if (typeof host !== 'undefined' && host && typeof host.call === 'function' && host.call !== Function.prototype.call) {
    // host.call 无内建超时：race 看门狗，host 卡住时面板不能永久假死
    let t
    const watchdog = new Promise(function (_, rej) { t = setTimeout(function () { rej(new Error('host 调用超时 (' + Math.round(CALL_TIMEOUT_MS / 1000) + 's)')) }, CALL_TIMEOUT_MS) })
    const r = await Promise.race([host.call('xq.call', { action: action, args: args || {} }), watchdog]).finally(function () { clearTimeout(t) })
    if (!r || !r.ok) throw new Error((r && r.error) || '调用失败')
    return r.data
  }
  // 超时 + 状态检查：host 卡住时不能让面板永久假死；非 JSON/5xx 给可读错误
  // AbortSignal.timeout 需 Chrome 103+/Safari 16+；老 WebView 缺失时退回 race 看门狗（不能永挂也不能全挂）
  let res
  if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) {
    try {
      res = await fetch('/xq-rpc', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: action, args: args || {} }), signal: AbortSignal.timeout(CALL_TIMEOUT_MS) })
    } catch (e) {
      if (e && (e.name === 'TimeoutError' || e.name === 'AbortError')) throw new Error('请求超时 (' + Math.round(CALL_TIMEOUT_MS / 1000) + 's)')
      throw e
    }
  } else {
    let t
    const watchdog = new Promise(function (_, rej) { t = setTimeout(function () { rej(new Error('请求超时 (' + Math.round(CALL_TIMEOUT_MS / 1000) + 's)')) }, CALL_TIMEOUT_MS) })
    res = await Promise.race([
      fetch('/xq-rpc', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: action, args: args || {} }) }),
      watchdog
    ]).finally(function () { clearTimeout(t) })
  }
  if (!res.ok) throw new Error('请求失败 (HTTP ' + res.status + ')')
  let r
  try { r = await res.json() } catch (e) { throw new Error('响应不是有效 JSON（host 异常）') }
  if (!r || !r.ok) throw new Error((r && r.error) || '调用失败')
  return r.data
}
