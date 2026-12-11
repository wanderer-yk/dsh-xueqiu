// qa/transport.mjs — 进程内 HTTP 传输层单测（假 fetch + 注入时钟，零网络）。
// 覆盖：选路（可用性/强制/降级窗口）、HTML 挑战页 → 5 分钟降级、连续抛错 → 2 分钟
// 降级、成功重置计数、cookie 消毒、fetchSeed 读 set-cookie、降级窗口过期自动回归。
import { makeHttp } from '../src/host/transport.js'

const results = []
function ok(cond, name, detail) {
  results.push(cond)
  console.log((cond ? '✅' : '❌') + ' ' + name + (cond ? '' : '  >> ' + String(detail).slice(0, 240)))
}
// 可控时钟
let nowMs = 1000000
const now = () => nowMs
const advance = (ms) => { nowMs += ms }
// 假 fetch：脚本化响应
function fakeFetch(script) {
  let calls = []
  const fn = async (url, init) => {
    calls.push({ url, init })
    const r = script.shift()
    if (!r) throw new Error('脚本耗尽')
    if (r.throw) throw new Error(r.throw)
    return { text: async () => r.text, headers: { getSetCookie: () => r.setCookie || [] } }
  }
  fn.calls = calls
  return fn
}

// ---- 1. 选路 ----
{
  const http = makeHttp({ fetchImpl: fakeFetch([{ text: '{"ok":1}' }]), now })
  ok(http.canFetch() === true, '有 fetch 实现 → 默认可用')
  const httpNoFetch = makeHttp({ now })
  ok(httpNoFetch.canFetch() === false, '无 fetch 实现 → 恒走 curl')
  const saved = process.env.XQ_TRANSPORT
  process.env.XQ_TRANSPORT = 'curl'
  ok(http.canFetch() === false, 'XQ_TRANSPORT=curl 强制走 curl（离线 QA 控制面）')
  process.env.XQ_TRANSPORT = saved
}

// ---- 2. 正常请求 + cookie 消毒 ----
{
  const ff = fakeFetch([{ text: '{"ec":0}' }])
  const http = makeHttp({ fetchImpl: ff, now, userAgent: 'UA-X' })
  const text = await http.request('https://stock.xueqiu.com/x', { cookie: 'xq_a_token=abc"def\r\nEvil: 1', timeoutMs: 5000 })
  ok(text === '{"ec":0}', '成功返回响应文本', text)
  const h = ff.calls[0].init.headers
  ok(h.Cookie === 'xq_a_token=abcdefEvil: 1', 'cookie 引号/换行已剥除（防 header 注入）', h.Cookie)
  ok(h['User-Agent'] === 'UA-X' && h.Referer === 'https://www.xueqiu.com/', 'UA/Referer 头就位')
  ok(http.canFetch() === true, '成功后不降级')
}

// ---- 3. HTML 挑战页 → 5 分钟降级 → 窗口过期回归 ----
{
  const ff = fakeFetch([{ text: '<!DOCTYPE html><html>' }, { text: '{"ec":0}' }])
  const http = makeHttp({ fetchImpl: ff, now })
  const text = await http.request('https://stock.xueqiu.com/x', {})
  ok(/DOCTYPE/.test(text), 'HTML 响应仍原样返回（JSON 分类在 getJSON 层）')
  ok(http.canFetch() === false, 'HTML 挑战页 → 立即进入降级窗口')
  advance(5 * 60 * 1000 + 1)
  ok(http.canFetch() === true, '5 分钟窗口过期自动回归 fetch')
}

// ---- 4. 连续 3 次抛错 → 2 分钟降级；成功重置计数 ----
{
  const ff = fakeFetch([{ throw: 'ECONNRESET' }, { throw: 'ECONNRESET' }, { text: '{"ec":0}' }, { throw: 'ECONNRESET' }, { throw: 'ECONNRESET' }, { throw: 'ECONNRESET' }])
  const http = makeHttp({ fetchImpl: ff, now })
  let threw = 0
  for (let i = 0; i < 2; i++) { try { await http.request('https://x', {}) } catch (e) { threw++ } }
  ok(threw === 2 && http.canFetch() === true, '1-2 次抛错不降级（可能是本机瞬时故障）')
  const okText = await http.request('https://x', {})
  ok(okText === '{"ec":0}', '成功重置抛错计数')
  threw = 0
  for (let i = 0; i < 3; i++) { try { await http.request('https://x', {}) } catch (e) { threw++ } }
  ok(threw === 3 && http.canFetch() === false, '连续 3 次抛错 → 2 分钟降级窗口')
  advance(2 * 60 * 1000 + 1)
  ok(http.canFetch() === true, '2 分钟窗口过期回归')
}

// ---- 5. fetchSeed：读 set-cookie + 缺 API 返回 null ----
{
  const ff = fakeFetch([{ text: '<html></html>', setCookie: ['xq_a_token=abc; Path=/', 'u=123; Path=/'] }])
  const http = makeHttp({ fetchImpl: ff, now, userAgent: 'UA-X' })
  const cookies = await http.fetchSeed('https://xueqiu.com/hq')
  ok(Array.isArray(cookies) && cookies.length === 2 && /xq_a_token=abc/.test(cookies[0]), 'fetchSeed 读回 set-cookie 数组', JSON.stringify(cookies))
  ok(ff.calls[0].init.headers['Sec-Fetch-Mode'] === 'navigate', '播种头带浏览器导航指纹')
  const noApi = makeHttp({ fetchImpl: async () => ({ text: async () => '', headers: {} }), now })
  ok((await noApi.fetchSeed('https://xueqiu.com/hq')) === null, '无 getSetCookie API → null（调用方落 curl 播种链）')
}

// ---- 6. 超时（无 AbortSignal 环境：race 看门狗）----
{
  const saved = globalThis.AbortSignal
  const fakeSignal = undefined
  // 模拟无 AbortSignal.timeout：临时藏掉
  const desc = Object.getOwnPropertyDescriptor(globalThis, 'AbortSignal')
  try { delete globalThis.AbortSignal } catch (e) { /* ignore */ }
  const hang = async () => new Promise((resolve) => setTimeout(resolve, 10000))
  const http = makeHttp({ fetchImpl: hang, now })
  const t0 = Date.now()
  let msg = ''
  try { await http.request('https://x', { timeoutMs: 120 }) } catch (e) { msg = String(e.message) }
  const wall = Date.now() - t0
  ok(/fetch 超时/.test(msg) && wall < 3000, 'race 看门狗在 timeoutMs 附近报错', msg + ' wall=' + wall + 'ms')
  if (desc) Object.defineProperty(globalThis, 'AbortSignal', desc)
  void fakeSignal
}

const failed = results.filter((r) => !r).length
console.log('========== transport 汇总 ==========')
console.log(`总计: ${results.length}，通过: ${results.length - failed}，失败: ${failed}`)
process.exit(failed ? 1 : 0)
