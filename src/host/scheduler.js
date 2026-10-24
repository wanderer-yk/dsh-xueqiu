// src/host/scheduler.js — 请求调度闸工厂：并发 2 + 最小间隔 100ms + 单次尝试 30s 看门狗。
// 工厂形态（timeoutFn 注入宿主 ctx.timeout）：gate/delay 与运行时观测 stats() 一并提供。
// 看门狗只覆盖「一次 curl（spec 15s）+ 队列最小间隔」；重试链的重播种/退避在闸外
// 进行（见 plugin.js getJSON.attemptChain），不受看门狗约束——链路总时长由客户端
// 25s 超时兜底（src/client/transport.js）。
export function makeScheduler(timeoutFn) {
  const MIN_GAP_MS = 100
  const MAX_CONCURRENCY = 2
  const GATE_TIMEOUT_MS = 30000
  let running = 0
  let lastStart = 0
  const waiters = []

  function delay(ms) { return new Promise(function (r) { timeoutFn(r, ms) }) }

  function pump() {
    while (running < MAX_CONCURRENCY && waiters.length) {
      const next = waiters.shift()
      running++
      next()
    }
  }

  function gate(fn) {
    return new Promise(function (resolve, reject) {
      waiters.push(async function () {
        let released = false
        function rel() {
          if (released) return
          released = true
          running--
          pump()
        }
        let settled = false
        let watchdog = null
        function settle(fnName, arg) {
          if (settled) return
          settled = true
          if (watchdog) { try { watchdog() } catch (e) { /* ignore */ } }
          if (fnName === 'resolve') resolve(arg)
          else reject(arg)
        }
        try { watchdog = timeoutFn(function () { rel(); settle('reject', new Error('[timeout] 请求超时(' + GATE_TIMEOUT_MS + 'ms)，已释放调度槽')) }, GATE_TIMEOUT_MS) } catch (e) { /* ignore */ }
        try {
          const wait = lastStart + MIN_GAP_MS - Date.now()
          if (wait > 0) await delay(wait)
          lastStart = Date.now()
          settle('resolve', await fn())
        } catch (e) {
          settle('reject', e)
        } finally {
          rel()
        }
      })
      pump()
    })
  }

  return {
    gate: gate,
    delay: delay,
    stats: function () { return { running: running, waiters: waiters.length } },
  }
}
