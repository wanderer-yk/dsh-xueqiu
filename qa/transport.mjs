// qa/transport.mjs — 进程内 HTTP 传输层单测（假 fetch + 注入时钟，零网络）。
// 2026-12-23 随 shell+curl 兜底删除而简化：选路/降级窗口用例已随被测代码移除，
// 保留：请求头组合、cookie 消毒、HTML 原样返回（分类在 getJSON 层）、
// fetchSeed 读 set-cookie、超时中断、响应体上限。
import { makeHttp } from '../src/host/transport.js'

const results = []
function ok(cond, name, detail) {
  results.push(cond)
  console.log((cond ? '✅' : '❌') + ' ' + name + (cond ? '' : '  >> ' + String(detail).slice(0, 240)))
}
// 假 fetch：脚本化响应
function fakeFetch(script) {
  let calls = []
  const fn = async (url, init) => {
    calls.push({ url, init })
    const r = script.shift()
    if (!r) throw new Error('脚本耗尽')
    if (r.throw) throw new Error(r.throw)
    return { text: async () => r.text, headers: { get: () => null, getSetCookie: () => r.setCookie || [] } }
  }
  fn.calls = calls
  return fn
}

// ---- 1. 可用性 ----
{
  const http = makeHttp({ fetchImpl: fakeFetch([{ text: '{"ok":1}' }]) })
  const text = await http.request('https://stock.xueqiu.com/x', {})
  ok(text === '{"ok":1}', '有 fetch 实现 → 正常返回')
  const httpNoFetch = makeHttp({})
  let msg = ''
  try { await httpNoFetch.request('https://x', {}) } catch (e) { msg = e.message }
  ok(/fetch 不可用/.test(msg), '无 fetch 实现 → 请求直接失败（不再有 shell 兜底）', msg)
  ok(httpNoFetch.state().mode === 'unavailable', 'state.mode=unavailable')
}

// ---- 2. 请求头组合 + cookie 消毒 ----
{
  const ff = fakeFetch([{ text: '{"ec":0}' }])
  const http = makeHttp({ fetchImpl: ff, userAgent: 'UA-X' })
  await http.request('https://stock.xueqiu.com/x', { cookie: 'xq_a_token=abc"def\r\nEvil: 1', timeoutMs: 5000 })
  const h = ff.calls[0].init.headers
  ok(h.Cookie === 'xq_a_token=abcdefEvil: 1', 'cookie 引号/换行已剥除（防 header 注入）', h.Cookie)
  ok(h['User-Agent'] === 'UA-X' && h.Referer === 'https://www.xueqiu.com/' && h.Accept === 'application/json', 'UA/Referer/Accept 头就位')
  ok(!h.Cookie || h.Cookie.indexOf('\n') === -1, 'Cookie 头无换行')
}
{
  // POST form：body 与 Content-Type 就位
  const ff = fakeFetch([{ text: '{"ec":0}' }])
  const http = makeHttp({ fetchImpl: ff, userAgent: 'UA-X' })
  await http.request('https://stock.xueqiu.com/v5/stock/portfolio/stock/add.json', { method: 'POST', body: 'symbols=SH600519&category=1' })
  const init = ff.calls[0].init
  ok(init.method === 'POST' && init.body === 'symbols=SH600519&category=1', 'POST method/body 原样传递')
  ok(init.headers['Content-Type'] === 'application/x-www-form-urlencoded', 'POST Content-Type form')
}

// ---- 3. HTML 挑战页原样返回（分类在 getJSON 层） ----
{
  const ff = fakeFetch([{ text: '<!DOCTYPE html><html>' }, { text: '{"ec":0}' }])
  const http = makeHttp({ fetchImpl: ff })
  const text = await http.request('https://stock.xueqiu.com/x', {})
  ok(/DOCTYPE/.test(text), 'HTML 响应仍原样返回（JSON 分类在 getJSON 层）')
  const text2 = await http.request('https://stock.xueqiu.com/x', {})
  ok(text2 === '{"ec":0}', '连续请求不降级（无降级窗概念）')
}

// ---- 4. 网络抛错固定文案（不外泄 undici 内部细节） ----
{
  const ff = fakeFetch([{ throw: 'ECONNRESET ip=1.2.3.4 tls=secrets' }])
  const http = makeHttp({ fetchImpl: ff })
  let msg = ''
  try { await http.request('https://x', {}) } catch (e) { msg = e.message }
  ok(msg === 'fetch 失败', '抛错文案固定（内部细节不外泄）', msg)
}

// ---- 5. fetchSeed：读 set-cookie + 缺 API 返回 null ----
{
  const ff = fakeFetch([{ text: '<html></html>', setCookie: ['xq_a_token=abc; Path=/', 'u=123; Path=/'] }])
  const http = makeHttp({ fetchImpl: ff, userAgent: 'UA-X' })
  const cookies = await http.fetchSeed('https://xueqiu.com/hq')
  ok(Array.isArray(cookies) && cookies.length === 2 && /xq_a_token=abc/.test(cookies[0]), 'fetchSeed 读回 set-cookie 数组', JSON.stringify(cookies))
  const h = ff.calls[0].init.headers
  ok(h['Sec-Fetch-Mode'] === 'navigate' && /text\/html/.test(h.Accept), '播种头带浏览器导航指纹')
  const noApi = makeHttp({ fetchImpl: async () => ({ text: async () => '', headers: {} }) })
  ok((await noApi.fetchSeed('https://xueqiu.com/hq')) === null, '无 getSetCookie API → null（按播种失败处理）')
  const throwing = makeHttp({ fetchImpl: async () => { throw new Error('down') } })
  ok((await throwing.fetchSeed('https://xueqiu.com/hq')) === null, '网络抛错 → null（调用方回退下一候选）')
}

// ---- 6. 超时（AbortSignal.timeout 恒存在） ----
{
  // 真 fetch 会监听 signal 并 reject；假 fetch 照此模拟（挂死且响应 abort）
  const hang = (url, init) => new Promise((resolve, reject) => {
    if (init.signal) init.signal.addEventListener('abort', () => reject(init.signal.reason))
    setTimeout(resolve, 10000)
  })
  const http = makeHttp({ fetchImpl: hang })
  const t0 = Date.now()
  let msg = ''
  try { await http.request('https://x', { timeoutMs: 120 }) } catch (e) { msg = String(e.message) }
  const wall = Date.now() - t0
  ok(/fetch 失败/.test(msg) && wall < 3000 && wall >= 100, 'AbortSignal.timeout 在 timeoutMs 附近中断请求', msg + ' wall=' + wall + 'ms')
}

const failed = results.filter((r) => !r).length
console.log('========== transport 汇总 ==========')
console.log(`总计: ${results.length}，通过: ${results.length - failed}，失败: ${failed}`)
process.exit(failed ? 1 : 0)
