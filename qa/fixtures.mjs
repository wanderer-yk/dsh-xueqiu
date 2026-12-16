// qa/fixtures.mjs — unit(U9)/edge/persist-upgrade/fence 四份重复夹具的共享真源（2026-12-16 提取）
// makeFakeShell 统一支持 __throw（U9 需要 run 抛错语义）与 __hang（edge 挂起场景）两个开关；
// 各测试脚本自己的 defaultRespond 响应表内容不同，仍留在各脚本内。
export const stockJson = (obj) => JSON.stringify(Object.assign({ error_code: 0, data: obj }))

export const KLINE = stockJson({
  column: ['timestamp', 'open', 'high', 'low', 'close', 'volume', 'amount', 'percent', 'chg', 'turnoverrate', 'pe', 'pb', 'market_capital'],
  item: [[1717000000000, 1, 2, 0.5, 1.5, 100, 200, 3, 0.5, 1, 10, 2, 1e10]],
})

export function makeFakeShell(respond) {
  const calls = []
  return {
    calls,
    resolve: (s) => s,
    run: async (spec) => {
      calls.push(spec.command)
      const out = respond(spec.command)
      if (out && out.__throw) throw new Error(out.__throw)
      if (out && out.__hang) return new Promise(() => {})
      return out
    },
  }
}
