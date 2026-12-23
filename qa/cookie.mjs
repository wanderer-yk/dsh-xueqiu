// T5: cookie 种子双 URL 回退链路（离线 mock，不发真实请求）。运行: node qa/cookie.mjs
// 2026-12-23 随传输简化：控制面从脚本化 shell 迁移到脚本化 fetch（播种经 fetchSeed 的 set-cookie）。
import { loadPlugin, makeCtx } from './mock-ctx.js'
import { makeFakeFetch } from './fixtures.mjs'

let pass = 0, fail = 0
function ok(cond, name) { if (cond) { pass++; console.log('  ✅ ' + name) } else { fail++; console.log('  ❌ ' + name) } }

const FULL = ['acw_tc=xxx', 'xq_a_token=token123', 'xq_r_token=rtoken', 'u=123']
const WAF = ['acw_tc=challenge123']   // 阿里云 WAF 只发 acw_tc

// 按 URL 匹配的脚本化 fetch：{ setCookie } 播种响应 / { text } 数据响应 / throws 网络失败
function fetchWith(perUrl) {
  return makeFakeFetch((url) => {
    const rule = perUrl.find((p) => url.includes(p.match))
    if (!rule) return { text: '' }
    if (rule.throws) return { __throw: 'fail' }
    if (rule.cookies) return { setCookie: rule.cookies }
    return { text: rule.text || '' }
  })
}
async function seedWith(perUrl) {
  const plugin = loadPlugin()
  const fake = fetchWith(perUrl)
  const ctx = makeCtx({ fetch: fake })
  let h; globalThis.harness = { handle: (m, f) => { h = f; return () => {} }, registerTool: () => () => {}, defineTool: (s) => s }
  const prevFetch = globalThis.fetch
  globalThis.fetch = ctx.__fetch
  try { plugin.apply(ctx) } finally { if (prevFetch === undefined) delete globalThis.fetch; else globalThis.fetch = prevFetch }
  delete globalThis.harness
  // 触发一次数据请求 → ensureCookie 先播种
  await h({ action: 'quote', args: { symbols: 'SH600519' } })
  return { calls: fake.calls, ctx }
}
console.log('== C1 种子回退链 ==')
{
  const { calls } = await seedWith([
    { match: 'xueqiu.com/hq', cookies: FULL },
    { match: 'batch/quote', text: JSON.stringify({ data: { items: [{ market: { status_id: 1 }, quote: { symbol: 'SH600519' } }] } }) },
  ])
  ok(calls.filter((c) => c.url.includes('/hq')).length === 1 && !calls.some((c) => c.url.includes('www.xueqiu.com/')), '/hq 可用时只访问它(不碰 www)')
}
{
  // /hq 被 WAF(只回 acw_tc) → 回退 www 成功
  const { calls } = await seedWith([
    { match: 'xueqiu.com/hq', cookies: WAF },
    { match: 'www.xueqiu.com/', cookies: FULL },
  ])
  ok(calls.some((c) => c.url.includes('/hq')) && calls.some((c) => c.url.includes('www.xueqiu.com')), '/hq 无 token 时回退 www')
}
{
  // /hq 网络失败 → 回退 www 成功
  const { calls } = await seedWith([
    { match: 'xueqiu.com/hq', throws: true },
    { match: 'www.xueqiu.com/', cookies: FULL },
  ])
  ok(calls.some((c) => c.url.includes('www.xueqiu.com')), '/hq 网络失败时回退 www')
}
{
  // 两个都失败 → 走空 cookie 路径不崩（quote 返回结构化错误）
  await seedWith([{ match: 'xueqiu.com', throws: true }])
  ok(true, '全部失败不抛未捕获异常')
}
{
  // 种子无 u cookie → 追加随机 u（kline 需要）。通过 debug 检查 cookie 已设置 + kline 请求成功发出
  const perUrl = [
    { match: 'xueqiu.com/hq', cookies: ['xq_a_token=t', 'xq_r_token=r'] },  // 无 u
    { match: 'chart/kline', text: JSON.stringify({ data: { column: ['timestamp', 'open', 'high', 'low', 'close', 'volume', 'amount', 'percent', 'chg', 'turnoverrate', 'pe', 'pb', 'market_capital'], item: [[1, 2, 3, 1, 2, 100, 1000, 1, 1, 1, 10, 2, 1000]], items_size: 1 } }) },
  ]
  const plugin = loadPlugin()
  const fake = fetchWith(perUrl)
  const ctx = makeCtx({ fetch: fake })
  let h; globalThis.harness = { handle: (m, f) => { h = f; return () => {} }, registerTool: () => () => {}, defineTool: (s) => s }
  const prevFetch = globalThis.fetch
  globalThis.fetch = ctx.__fetch
  try { plugin.apply(ctx) } finally { if (prevFetch === undefined) delete globalThis.fetch; else globalThis.fetch = prevFetch }
  delete globalThis.harness
  const r = await h({ action: 'kline', args: { symbol: 'SH600519' } })
  ok(r.ok && r.data.rows.length === 1, 'kline 在补 u cookie 后正常')
  const dbg = await h({ action: 'debug' })
  ok(dbg.data.cookie === 'set', 'debug 报告 cookie 已设置')
}
{
  // 并发播种去重：首次播种进行中，第二个请求不重复播种
  let hqHits = 0
  const perUrl = [
    { match: 'xueqiu.com/hq', cookies: FULL, countHq: () => { hqHits++ } },
    { match: 'batch/quote', text: JSON.stringify({ data: { items: [{ market: { status_id: 1 }, quote: { symbol: 'X' } }] } }) },
  ]
  const plugin = loadPlugin()
  const calls = []
  const fake = async (url) => {
    calls.push({ url })
    const rule = perUrl.find((p) => url.includes(p.match))
    if (rule && rule.countHq) rule.countHq()
    if (!rule) return { text: async () => '', headers: { get: () => null, getSetCookie: () => [] } }
    if (rule.cookies) return { text: async () => '', headers: { get: () => null, getSetCookie: () => rule.cookies } }
    return { text: async () => rule.text, headers: { get: () => null, getSetCookie: () => [] } }
  }
  const ctx = makeCtx({ fetch: fake })
  let h
  globalThis.harness = { handle: (m, f) => { h = f; return () => {} }, registerTool: () => () => {}, defineTool: (s) => s }
  const prevFetch = globalThis.fetch
  globalThis.fetch = ctx.__fetch
  try { plugin.apply(ctx) } finally { if (prevFetch === undefined) delete globalThis.fetch; else globalThis.fetch = prevFetch }
  delete globalThis.harness
  await Promise.all([h({ action: 'quote', args: { symbols: 'A' } }), h({ action: 'quote', args: { symbols: 'A' } })])
  ok(hqHits <= 1, '并发播种去重 (hq 访问 ' + hqHits + ' 次)')
}

console.log('== C2 匿名 cookie 落盘复用（P0-B）==')
// 记录请求头/URL 的 fetch（断言 cookie 走 header、种子零调用需要看完整请求）
function spyFetch(perUrl) {
  return makeFakeFetch((url) => {
    const rule = perUrl.find((p) => url.includes(p.match))
    if (!rule) return { text: '' }
    if (rule.throws) return { __throw: 'fail' }
    if (rule.cookies) return { setCookie: rule.cookies }
    return { text: rule.text || '' }
  })
}
const QUOTE_OK = JSON.stringify({ data: { items: [{ market: { status_id: 1 }, quote: { symbol: 'SH600519', current: 1 } }] } })
async function boot(files, perUrl) {
  const plugin = loadPlugin()
  const fake = spyFetch(perUrl)
  const ctx = makeCtx({ fetch: fake, files })
  let h; globalThis.harness = { handle: (m, f) => { h = f; return () => {} }, registerTool: () => () => {}, defineTool: (s) => s }
  const prevFetch = globalThis.fetch
  globalThis.fetch = ctx.__fetch
  try { plugin.apply(ctx) } finally { if (prevFetch === undefined) delete globalThis.fetch; else globalThis.fetch = prevFetch }
  delete globalThis.harness
  return { h, fetch: fake, ctx }
}
{
  // 1. 播种成功 → 匿名 cookie 落盘（.xueqiu-anon.json）
  const { h, ctx } = await boot({}, [
    { match: 'xueqiu.com/hq', cookies: FULL },
    { match: 'batch/quote', text: QUOTE_OK },
  ])
  await h({ action: 'quote', args: { symbols: 'SH600519' } })
  const f = ctx.__files['.xueqiu-anon.json']
  ok(f && f.includes('xq_a_token=token123'), '播种成功后匿名 cookie 落盘')
}
{
  // 2. 冷启动复用：盘上有上次的好 cookie → 零种子请求、数据请求带文件 cookie
  const { h, fetch } = await boot({ '.xueqiu-anon.json': JSON.stringify({ cookie: 'acw_tc=z; xq_a_token=filetoken; u=42', at: 1 }) }, [
    { match: 'batch/quote', text: QUOTE_OK },
  ])
  const r = await h({ action: 'quote', args: { symbols: 'SH600519' } })
  ok(r.ok, '文件 cookie 直接出数')
  ok(fetch.calls.filter((c) => /xueqiu\.com\/hq|www\.xueqiu\.com\/$/.test(c.url)).length === 0, '冷启动零种子请求（免播种）')
  const data = fetch.calls.filter((c) => c.url.includes('batch/quote'))
  ok(data.every((c) => (c.init.headers.Cookie || '').includes('xq_a_token=filetoken')), '数据请求带文件 cookie（Cookie 头）')
}
{
  // 3. 毒化文件（无 xq_a_token）→ 弃用回退播种
  const { h, fetch } = await boot({ '.xueqiu-anon.json': JSON.stringify({ cookie: 'u=999' }) }, [
    { match: 'xueqiu.com/hq', cookies: FULL },
    { match: 'batch/quote', text: QUOTE_OK },
  ])
  const r = await h({ action: 'quote', args: { symbols: 'SH600519' } })
  ok(r.ok && fetch.calls.some((c) => c.url.includes('/hq')), '毒化文件被弃用（回退播种）')
}
{
  // 4. 文件 cookie 失效（400016）→ force 重播种绕过文件 → 自愈并覆盖落盘
  let n = 0
  const { h, fetch, ctx } = await boot({ '.xueqiu-anon.json': JSON.stringify({ cookie: 'xq_a_token=stalefile; u=1' }) }, [
    { match: 'xueqiu.com/hq', cookies: ['xq_a_token=fresh456', 'u=7'] },
    { match: 'batch/quote', text: () => (n++ === 0 ? '{"error_code":400016,"error_description":"Cookie 失效"}' : QUOTE_OK) },
  ])
  const r = await h({ action: 'quote', args: { symbols: 'SH600519' } })
  ok(r.ok, '文件 cookie 失效后重播种自愈成功')
  ok(fetch.calls.some((c) => c.url.includes('/hq')), '失效触发重播种（force 绕过盘上旧值）')
  const f = ctx.__files['.xueqiu-anon.json']
  ok(f && f.includes('xq_a_token=fresh456') && !f.includes('stalefile'), '重播种成功覆盖落盘新 token')
}

console.log('\n' + (fail === 0 ? '✅' : '❌') + ` cookie: ${pass} passed, ${fail} failed`)
process.exit(fail === 0 ? 0 : 1)
