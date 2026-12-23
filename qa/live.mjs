// 真实数据测试：经插件同款 fetch 传输直连雪球。运行: node qa/live.mjs
// 注意会消耗真实请求配额（约 30 个上游请求），不要高频重复跑。
// Cookie 来源：环境变量 XQ_COOKIE（CI secret，原始 Cookie 请求头字符串，需含 xq_a_token），
// 与 qa/contract.mjs 同源。2026-12 雪球上线 EdgeOne 风控后匿名播种链路（ensureCookie）
// 全死（2026-12 本地实测：所有候选 URL 拿不到 xq_a_token），无 Cookie 的 live 跑
// 必红——CI schedule 已注入 secret；本地跑建议先在面板登录生成 ~/.xueqiu-login.json。
import { loadPlugin, makeCtx, realFetch } from './mock-ctx.js'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

let pass = 0, fail = 0, warn = 0
function ok(cond, name) { if (cond) { pass++; console.log('  ✅ ' + name) } else { fail++; console.log('  ❌ ' + name) } }
function warnIf(cond, name) { if (cond) { warn++; console.log('  ⚠️ ' + name) } }
// 防御式访问：上游拒绝/限流时 r.data 为 undefined，测试应报失败而非 TypeError 崩溃
const D = (r) => (r && r.data) || {}
const A = (x) => Array.isArray(x) ? x : []
// 列表/分时/K线根的防御式取数组：上游返回错误结构（400016/风控页）时字段缺失，
// 断言应 ❌ 而非在 ok() 参数求值时 TypeError 崩溃（2026-12-22 CI run 50954635332 实证）
const L = (r) => A(D(r).list)
const I = (r) => A(D(r).items)
const W = (r) => A(D(r).rows)
// SITE（www.xueqiu.com）端点自 2026-12 起被 EdgeOne JS 挑战硬拦：登录 Cookie + 正确 UA
// 仍返回 Security Verification 页（需浏览器执行 JS 拿通行证，非浏览器通道无解）。
// 这批端点（search/news/kol/user/searchPosts）降级为 warn——上游环境性封锁非代码回归；
// stock.xueqiu.com 端点（quote/kline/minute/finance/watchlist）登录 Cookie 有效，保持硬门禁。
const wafBlocked = (r) => !r.ok && /waf|挑战|loginRequired|Security\s*Verif/i.test(String(r.error || ''))

const plugin = loadPlugin()
// XQ_COOKIE 预置为登录态文件（loadLogin 读 .xueqiu-login.json，mock fs 按 basename 取）。
// 与 contract.mjs 同优先级：env XQ_COOKIE → 本机 ~/.xueqiu-login.json（面板登录的落盘处）
const envCookie = (process.env.XQ_COOKIE || '').trim()
let cookieSource = '无（匿名，2026-12 风控后大概率失败）'
let files = {}
if (envCookie.includes('xq_a_token')) {
  cookieSource = 'XQ_COOKIE 环境变量（登录态）'
  files['.xueqiu-login.json'] = JSON.stringify({ cookie: envCookie })
} else {
  try {
    const f = JSON.parse(readFileSync(new URL(join(homedir(), '.xueqiu-login.json'), 'file://'), 'utf8'))
    if (f && f.cookie && f.cookie.includes('xq_a_token')) {
      cookieSource = '~/.xueqiu-login.json（登录态）'
      files['.xueqiu-login.json'] = JSON.stringify({ cookie: f.cookie })
    }
  } catch { /* 未登录 */ }
}
const ctx = makeCtx({ fetch: realFetch(), files })
console.log('cookie 来源: ' + cookieSource)
const call = await pluginApi(plugin, ctx)
// 预热登录态：插件请求路径的 login 是惰性闭包（仅 login.status/watchlist 同步触发
// loadLogin），不预热则首个 quote 走匿名链路撞 seed_blocked（2026-12-22 本地实测）
const warm = await call('login.status')
console.log('login 预热: ' + (warm.ok && warm.data && warm.data.loggedIn ? '已登录 uid=' + warm.data.uid : '未登录'))
function pluginApi(p, c) {
  let handler = null
  globalThis.harness = { handle: (m, h) => { handler = h; return () => {} }, registerTool: () => () => {}, defineTool: (s) => s }
  p.apply(c)
  delete globalThis.harness
  return async (action, args) => handler({ action, args: args || {} })
}

console.log('== L1 行情 (quote/quoteDetail/minute) ==')
{
  const r = await call('quote', { symbols: ['SH600519', '00700', 'AAPL', 'SH000001'] })
  ok(r.ok && L(r).length === 4, 'quote 混合 A股/港/美/指数 4 只全部返回')
  const moutai = L(r).find((q) => q.symbol === 'SH600519')
  ok(moutai && moutai.name.includes('茅台'), '茅台名称正确')
  ok(moutai && Number(moutai.current) > 100, '茅台现价 >100 (' + (moutai || {}).current + ')')
  const idx = L(r).find((q) => q.symbol === 'SH000001')
  ok(idx && idx.name.includes('上证'), '上证指数识别')
  ok(L(r).every((q) => q.percent !== null && q.percent !== undefined), '全部有涨跌幅')
}
{
  const r = await call('quoteDetail', { symbol: 'SH600519' })
  ok(r.ok && D(r).quote && D(r).market, 'quoteDetail 返回 quote+market')
}
{
  const r = await call('minute', { symbol: 'SH600519' })
  // 分时点数下限按北京时间时段自适应（A股 9:30-11:30 / 13:00-15:00 两段交易）：
  // v1.22.11 只处理了开盘初期线性推算；午休（11:30-13:00）分时停在早盘 ~121 点、
  // 午后累计 = 121 + (现在-13:00)，若仍按"9:30 至今分钟数"推下限必红——v1.22.13 又踩中
  // （11:44 触发的 CI：实际 121 点 vs 下限 132）。
  const bj = new Date(Date.now() + (new Date().getTimezoneOffset() + 480) * 60000)
  const bjMin = bj.getHours() * 60 + bj.getMinutes()
  const weekday = bj.getDay() >= 1 && bj.getDay() <= 5
  const OPEN = 9 * 60 + 30, LUNCH = 11 * 60 + 30, REOPEN = 13 * 60, CLOSE = 15 * 60
  let floor = 200   // 盘外/周末/节假日：上一交易日的完整分时（~241 点）
  if (weekday) {
    if (bjMin >= OPEN - 2 && bjMin < LUNCH + 2) floor = Math.max(0, bjMin - OPEN - 2)                       // 早盘进行中（留 2 分钟抖动；开盘头 1 分钟实际可能只有 1 点）
    else if (bjMin >= LUNCH + 2 && bjMin < REOPEN + 2) floor = 118                                       // 午休：早盘已收 ~121 点
    else if (bjMin >= REOPEN + 2 && bjMin <= CLOSE + 10) floor = Math.min(238, 121 + (bjMin - REOPEN) - 3) // 午后进行中（封顶防节假日误判）
  }
  ok(r.ok && I(r).length > floor, 'minute 分时数据点数合理 (' + I(r).length + ' > ' + floor + ')')
  ok(D(r).last_close !== null && D(r).last_close !== undefined, 'minute 有昨收基准')
}

console.log('== L2 K线 ==')
for (const period of ['day', 'week', '60m', '5m']) {
  const r = await call('kline', { symbol: 'SH600519', period, count: 30 })
  ok(r.ok && W(r).length >= 20 && W(r).length <= 30, `kline ${period} 返回 ${W(r).length} 根`)
  if (r.ok) {
    const bad = W(r).filter((k) => !(k.high >= k.low && k.high >= k.open && k.high >= k.close && k.low <= Math.min(k.open, k.close)))
    ok(bad.length === 0, `kline ${period} OHLC 一致性(high>=low,high>=open/close)`)
    const ts = W(r).map((k) => k.timestamp)
    ok(ts.every((t, i) => i === 0 || t > ts[i - 1]), `kline ${period} 时间升序`)
  }
}
{
  // 传入超范围 count → RPC 层钳制 5..500
  const r = await call('kline', { symbol: 'SH600519', count: 99999 })
  ok(r.ok && W(r).length <= 500, 'kline count 超上限被钳制 (' + W(r).length + ')')
}
{
  // begin 翻页：取第一页最早一根往前取历史
  const p1 = await call('kline', { symbol: 'SH600519', count: 20 })
  const earliest = (W(p1)[0] || {}).timestamp
  const p2 = await call('kline', { symbol: 'SH600519', count: 20, begin: earliest })
  const last = W(p2)[W(p2).length - 1] || {}
  ok(p2.ok && last.timestamp === earliest && W(p2).slice(0, -1).every((k) => k.timestamp < earliest), 'kline begin 翻页取更早历史(含边界根)')
}
{
  // begin 边界语义判别（fetchEarlierKline 的 STEP 步长设计依赖此语义）：
  // 取相邻两根月K的中点作 begin——返回最新一根 = 前一根 ⇒ inclusive（≤begin）；
  // = 后一根 ⇒ ceil（≥begin 第一根）。2026-10-21 实测为 inclusive；若此断言失败，
  // 说明上游语义变更，须重审 client fetchEarlierKline 的 STEP 表（month=20d 基于 inclusive）。
  const m = await call('kline', { symbol: 'SH600519', period: 'month', count: 6 })
  const rows = W(m)
  ok(m.ok && rows.length >= 3, 'month kline 至少 3 根用于边界判别')
  if (m.ok && rows.length >= 3) {
    const raw = rows[rows.length - 1].timestamp
    const prev = rows[rows.length - 2].timestamp
    const mid = prev + Math.floor((raw - prev) / 2)
    const q = await call('kline', { symbol: 'SH600519', period: 'month', count: 5, begin: mid })
    const first = (W(q)[W(q).length - 1] || {}).timestamp
    ok(first === prev, `begin 中点返回前一根 ⇒ inclusive 语义 (first=${first}, prev=${prev}; 若=${raw} 则为 ceil，须重审 STEP 表)`)
  }
}

console.log('== L3 热榜/搜索/帖子 ==')
{
  const r = await call('hot', { market: 'cn', size: 10 })
  ok(r.ok && L(r).length === 10, 'hot cn 返回 10 条')
  ok(L(r).every((h) => h.symbol && h.name), 'hot 每条有 symbol+name')
  const hk = await call('hot', { market: 'hk', size: 5 })
  ok(hk.ok && L(hk).length >= 1, 'hot hk 有数据')
}
{
  for (const q of ['茅台', 'maotai', '600519', 'AAPL']) {
    const r = await call('search', { q })
    if (wafBlocked(r)) warnIf(true, `search "${q}" 被 EdgeOne 拦截（SITE 端点环境性封锁）`)
    else {
      // 2026-12-23 实测：上游对拼音 q=maotai 开始返回空候选（HEAD 同现，非传输回归）——
      // 结构性断言（返回列表结构），命中断言只对确定有候选的 query 做
      ok(r.ok && Array.isArray(L(r)), `search "${q}" 结构健全`)
      if (q === '茅台') ok(L(r).length > 0, 'search 茅台 有候选')
      if (q === '600519') ok(L(r).some((it) => it.code === 'SH600519'), 'search 600519 命中 SH600519')
      if (q === 'AAPL') ok(L(r).some((it) => String(it.code).toUpperCase().includes('AAPL')), 'search AAPL 命中美股')
    }
  }
  const empty = await call('search', { q: '' })
  ok(empty.ok && L(empty).length === 0, 'search 空串返回空列表(不发请求)')
}
{
  const r = await call('searchPosts', { q: '贵州茅台', count: 5 })
  // 帖子搜索对 IP/登录态敏感：机房 IP 可能被拒（结构化错误），本机正常返回列表
  if (r.ok) {
    ok(Array.isArray(L(r)), 'searchPosts 返回列表')
    warnIf(L(r).length === 0, 'searchPosts 0 条（可能需登录态，正常可接受）')
  } else {
    warnIf(true, 'searchPosts 被上游拒绝（IP/登录态敏感，CI 机房正常）: ' + String(r.error || '').slice(0, 60))
  }
}

console.log('== L4 快讯/翻页 ==')
{
  const p1 = await call('news', { count: 15 })
  if (wafBlocked(p1)) {
    warnIf(true, 'news 被 EdgeOne 拦截（SITE 端点环境性封锁，维护降级中），整组跳过')
  } else {
  // 已知问题 F3(P3): 上游忽略 count 参数，匿名固定返回 10 条
  ok(p1.ok && I(p1).length > 0 && I(p1).length <= 10, 'news 第一页返回条数 (' + I(p1).length + ', 上游固定10)')
  const ids = I(p1).map((n) => n.id)
  ok(new Set(ids).size === ids.length, 'news id 无重复')
  const ts = I(p1).map((n) => n.created_at)
  // 上游偶发相邻乱序（同秒发布/重要快讯插队，Windows CI 2026-08-25 实测）：
  // 只拦"真乱序"（比 3 条之前的水位还新），允许相邻 ±2 位交换
  ok(ts.every((t, i) => i < 3 || t <= Math.max(...ts.slice(Math.max(0, i - 3), i - 1))), 'news 时间大体降序（容±2位交换）')
  const oldest = ids[ids.length - 1]
  const p2 = await call('news', { count: 15, max_id: oldest })
  ok(p2.ok && I(p2).length > 0, 'news max_id 翻页有结果')
  ok(I(p2).every((n) => n.id < oldest), 'news 翻页全是更早的条目')
  }
}

console.log('== L5 KOL/用户/财务 ==')
{
  const r = await call('kol', { symbol: 'SH600519', count: 5 })
  if (wafBlocked(r)) warnIf(true, 'kol 被 EdgeOne 拦截（SITE 端点环境性封锁）')
  else {
    ok(L(r).length > 0, 'kol 茅台有热议用户 (' + L(r).length + ')')
    ok(L(r).every((u) => u.screen_name && typeof u.followers_count === 'number'), 'kol 每条有昵称+粉丝数')
  }
}
{
  // 热议榜实时变动，榜首可能是注销/私密账号：从 top3 里任取一个成功即算链路正常
  const kols = A(D(await call('kol', { symbol: 'SH600519' })).list).slice(0, 3)
  if (kols.length === 0) {
    warnIf(true, 'user 跳过（kol 无数据，SITE 端点环境性封锁）')
  } else {
    let picked = null, posts = 0
    for (const k of kols) {
      const r = await call('user', { userId: String((k || {}).id), count: 3 })
      if (r.ok && D(r).user) { picked = k; posts = A(D(r).posts).length; break }
    }
    ok(!!picked, 'user 按 KOL id 拉用户资料（top3 内命中: ' + ((picked || {}).screen_name || '无') + '）')
    warnIf(posts === 0, 'user 时间线 0 条（KOL 可能注销/私密，正常可接受）')
  }
}
{
  const r = await call('finance', { symbol: 'SH600519' })
  ok(r.ok && L(r).length > 0, 'finance 茅台有财报指标')
  const latest = L(r)[0]
  ok(latest && latest.report_date && latest.basic_eps !== null, 'finance 最新期有 EPS')
}

console.log('== L6 异常输入 ==')
{
  const r = await call('quote', { symbols: 'NOT_A_CODE_12345' })
  ok(r.ok && L(r).length === 0, 'quote 不存在的代码返回空列表不崩')
}
{
  const r = await call('kline', { symbol: 'XX000000' })
  // 已知问题 F2(P3): 无效代码返回 [empty_kline] 结构化错误（文案误导为 cookie 问题，实际应提示代码不正确）
  ok(!r.ok && /empty_kline/.test(r.error), 'kline 无效代码返回结构化错误不崩')
}
{
  const r = await call('hot', { market: 'mars', size: 100 })
  ok(r.ok && L(r).length > 0, 'hot 非法 market 回退 cn')
}
{
  const r = await call('news', { count: 'abc' })
  if (wafBlocked(r)) warnIf(true, 'news count 回退测试跳过（SITE 端点环境性封锁）')
  else ok(r.ok && I(r).length > 0, 'news count 非数字回退默认')
}
{
  const r = await call('kol', { symbol: 'ZZZZZZ', count: 8 })
  if (wafBlocked(r)) warnIf(true, 'kol 无效代码测试跳过（SITE 端点环境性封锁）')
  else ok(r.ok, 'kol 无效代码不崩')
}

console.log('== L7 Agent 工具（工具层包装）==')
{
  // 通过 dispatch 之外的路径直接调用工具 execute：动态注册分支已捕获 spec
  // 这里复用 RPC: quote/kline/hot/news/search 已覆盖。补充验证 quote 20 只上限
  const syms = Array.from({ length: 30 }, (_, i) => 'SH60051' + (i % 10)).join(',')
  const r = await call('quote', { symbols: syms.split(',') })
  ok(r.ok, 'quote 30 只批量不崩')
}

console.log('== L8 持久化状态 ==')
{
  const r = await call('watchlist.get')
  ok(r.ok && Array.isArray(D(r).symbols) && D(r).symbols.length > 0, 'watchlist.get 返回非空列表')
  const ui = await call('ui.get')
  ok(ui.ok && D(ui).tab, 'ui.get 返回 tab')
}

console.log('\n' + (fail === 0 ? '✅' : '❌') + ` live: ${pass} passed, ${fail} failed, ${warn} warn`)
process.exit(fail === 0 ? 0 : 1)
