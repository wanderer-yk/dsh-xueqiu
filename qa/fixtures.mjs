// qa/fixtures.mjs — unit(U9)/edge/persist-upgrade/fence 四份重复夹具的共享真源（2026-12-16 提取）
// 2026-12-23 随传输简化从 makeFakeShell 迁移到 makeFakeFetch：控制面按 URL 子串匹配，
// 语义与旧 shell 版对齐——{ text }（响应体）、{ setCookie }（播种响应头）、
// __throw（网络层抛错 → 插件归类 network）、__hang（挂起场景）。
// 各测试脚本自己的 defaultRespond 响应表内容不同，仍留在各脚本内。
export const stockJson = (obj) => JSON.stringify(Object.assign({ error_code: 0, data: obj }))

export const KLINE = stockJson({
  column: ['timestamp', 'open', 'high', 'low', 'close', 'volume', 'amount', 'percent', 'chg', 'turnoverrate', 'pe', 'pb', 'market_capital'],
  item: [[1717000000000, 1, 2, 0.5, 1.5, 100, 200, 3, 0.5, 1, 10, 2, 1e10]],
})

export function makeFakeFetch(respond) {
  const calls = []
  const fn = async (url, init) => {
    calls.push({ url, init })
    const out = respond(url, init)
    if (out && out.__throw) throw new Error(out.__throw)
    if (out && out.__hang) return new Promise(() => {})
    return {
      text: async () => (out && typeof out.text === 'function') ? out.text(url, init) : ((out && out.text) || ''),
      headers: {
        get: (name) => (name && String(name).toLowerCase() === 'content-length' && out && out.len != null) ? String(out.len) : null,
        getSetCookie: () => (out && out.setCookie) || [],
      },
    }
  }
  fn.calls = calls
  return fn
}
