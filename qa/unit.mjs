// 离线单测：脚本化 fetch，不发真实网络请求。运行: node qa/unit.mjs
// （静态安装形态不再双跑：src/index.js 是手写两行再导出，host-entry.mjs 已断言入口形态，
// gen-static --check 保证生成物与真源字节一致——v1.7.0 类包装层回归已结构性消失）
import { loadPlugin, makeCtx, pluginApi } from './mock-ctx.js'
import { stockJson, KLINE, makeFakeFetch } from './fixtures.mjs'

// 假时钟接缝（2026-12-15）：gate 看门狗 400ms（生产 30s），U8 用例从 35s 真实睡眠
// 压到亚秒。必须在首次 loadPlugin() 之前设置——常量在插件模块加载时读取
process.env.XQ_GATE_TIMEOUT_MS = process.env.XQ_GATE_TIMEOUT_MS || '400'

console.log('== 形态: dynamic ==')

let pass = 0, fail = 0
function ok(cond, name) { if (cond) { pass++; console.log('  ✅ ' + name) } else { fail++; console.log('  ❌ ' + name) } }
// RPC 层把业务错误包成 {ok:false,error} 而非抛异常——两种都算"拒绝"
async function rejects(fn, re, name) {
  let r
  try { r = await fn() } catch (e) { ok(re.test(e.message), name + ' [' + e.message.slice(0, 60) + ']'); return }
  if (r && r.ok === false) { ok(re.test(r.error || ''), name + ' [' + String(r.error || '').slice(0, 60) + ']') }
  else { fail++; console.log('  ❌ ' + name + ' (未拒绝)') }
}

// ---- 可脚本化 fetch：按 URL 子串返回响应，记录请求（2026-12-23 自 scriptShell 迁移）----
function scriptFetch(scripts) {
  const calls = []
  const fn = async (url, init) => {
    calls.push({ url, at: Date.now(), init })
    const hit = scripts.find((s) => url.includes(s.match))
    if (!hit) return { text: async () => '', headers: { get: () => null, getSetCookie: () => [] } }   // 空响应
    if (hit.throws) throw new Error('boom')
    const text = typeof hit.body === 'function' ? hit.body(url, calls.length) : hit.body
    return { text: async () => text || '', headers: { get: () => null, getSetCookie: () => [] } }
  }
  fn.calls = calls
  return fn
}
const WLSJ = (syms) => JSON.stringify({ symbols: syms, lastSyncAt: 0 })
const quoteBody = (sym, cur) => JSON.stringify({ error_code: 0, data: { items: [{ market: { status_id: 1 }, quote: { symbol: sym, name: 'T', current: cur, percent: 1 } }] } })

async function fresh(scripts, files) {
  const plugin = loadPlugin()
  const fetch = scripts ? scriptFetch(scripts) : undefined
  const ctx = makeCtx({ fetch, files })
  const call = await pluginApi(plugin, ctx)
  return { call, shell: fetch, ctx }   // 键名保留 shell：存量断言 shell.calls 无需改动
}

console.log('== U1 调度与缓存 ==')
{
  // TTL 缓存命中：同一 URL 第二次不发请求
  const { call, shell } = await fresh([{ match: 'batch/quote', body: quoteBody('SH600519', 100) }])
  await call('quote', { symbols: 'SH600519' })
  await call('quote', { symbols: 'SH600519' })
  ok(shell.calls.filter((c) => c.url.includes('batch/quote')).length === 1, 'TTL 缓存内第二次命中缓存(仅1次上游请求)')
}
{
  // TTL 过期：伪造时间不好做——用 ttl=0 的接口重复调用验证无缓存路径 + inflight 去重
  const { call, shell } = await fresh([{ match: 'batch/quote', body: quoteBody('SH600519', 1) }])
  await Promise.all([call('quote', { symbols: 'SH600519' }), call('quote', { symbols: 'SH600519' })])
  ok(shell.calls.filter((c) => c.url.includes('batch/quote')).length === 1, '并发同 URL in-flight 去重(1次数据请求, 总请求=' + shell.calls.length + ')')
}
{
  // 请求最小间隔 100ms：并发 3 个不同 URL，任两次实际启动间隔 >= ~90ms
  const { call, shell } = await fresh([
    { match: 'symbol=SH600519', body: quoteBody('SH600519', 1) },
    { match: 'symbol=SZ000001', body: quoteBody('SZ000001', 2) },
    { match: 'symbol=SH601318', body: quoteBody('SH601318', 3) },
  ])
  await Promise.all([
    call('quoteDetail', { symbol: 'SH600519' }), call('quoteDetail', { symbol: 'SZ000001' }), call('quoteDetail', { symbol: 'SH601318' }),
  ])
  // 只统计被 gate 节流的数据请求（cookie 种子的 2 次 curl 不走 gate，属预期并发）
  const gated = shell.calls.filter((c) => c.url.includes('symbol='))
  const gaps = gated.map((c, i) => (i === 0 ? 999 : c.at - gated[i - 1].at))
  // 允许并发 2 造成的成对突发(<90ms)，但连续突发不得超过 2 个
  let burst = 1, bad = false
  for (let i = 1; i < gaps.length; i++) { if (gaps[i] < 90) { if (++burst > 2) bad = true } else burst = 1 }
  ok(!bad, '最小间隔节流生效(突发≤2) (gaps=' + gaps.join(',') + ')')
}
{
  // cache stampede 冒烟：TTL 接口(quoteDetail 15s)并发 5 个不同 URL miss + 同 URL 重复 3 次
  // 期望：每个不同 URL 恰好 1 次上游请求（miss 时不重复回源），同 URL 全部命中 in-flight 共享
  const syms = ['SH600519', 'SZ000001', 'SH601318', 'AAPL', '00700']
  const { call, shell } = await fresh(syms.map((s) => ({ match: 'symbol=' + s, body: quoteBody(s, 1) })))
  const tasks = []
  for (const s of syms) for (let i = 0; i < 3; i++) tasks.push(call('quoteDetail', { symbol: s }))
  const rs = await Promise.all(tasks)
  ok(rs.every((r) => r.ok), '并发 15 个请求（5 URL × 3）全部成功')
  const dataCalls = shell.calls.filter((c) => syms.some((s) => c.url.includes('symbol=' + s)))
  ok(dataCalls.length === 5, '每个 URL miss 仅回源 1 次，无 stampede (上游请求=' + dataCalls.length + ')')
}
{
  // 重试链：network 失败一次后成功
  let n = 0
  const { call } = await fresh([{ match: 'batch/quote', body: () => (n++ === 0 ? null : quoteBody('SH600519', 5)) }])
  const r = await call('quote', { symbols: 'SH600519' })
  ok(r.ok && r.data.list[0].current === 5, 'network 错误重试一次后成功')
}
{
  // 重试链：纯垃圾文本（非 HTML）报 [parse] 且不重试
  const { call, shell } = await fresh([{ match: 'batch/quote', body: 'not json at all' }])
  const r = await call('quote', { symbols: 'SH600519' })
  ok(!r.ok && /parse/.test(r.error), '非 JSON 非 HTML 响应报 [parse] 且不重试 (请求次数=' + shell.calls.length + ')')
}
{
  // waf 自愈：HTML 挑战页 → 重新播种 cookie 后重试成功（v1.22.16 行为变更，原为 [parse] 不重试）
  let n = 0
  const { call, shell } = await fresh([{ match: 'batch/quote', body: () => (n++ === 0 ? '<!DOCTYPE html><html><head>acw_sc</head></html>' : quoteBody('SH600519', 9)) }])
  const r = await call('quote', { symbols: 'SH600519' })
  ok(r.ok && r.data.list[0].current === 9, 'WAF 挑战页自动重播种并重试成功')
  ok(shell.calls.filter((c) => c.url.includes('xueqiu.com/hq')).length >= 1, 'WAF 触发了 cookie 重播种')
}
{
  // 重试编排出闸（P1）：waf 退避/重播种在调度闸外进行——链路进行中调度槽应为空闲。
  // 旧实现整条重试链占着 gate 槽跑（重播种期间 running 恒 1，并发槽被白占，
  // 且最坏 ~50s 撞穿 30s 看门狗把自愈链报成 [timeout]）。
  // mock 数据请求即时返回 waf 页 → 链路进入 500ms 退避窗口；t=200ms 时 debug 观测。
  const { call } = await fresh([{ match: 'batch/quote', body: () => '<!DOCTYPE html><html>waf</html>' }])
  const inflight = call('quote', { symbols: 'SH600519' })   // 不 await：链路进行中观测
  await new Promise((r) => setTimeout(r, 200))               // 落入 waf 500ms 退避窗（mock curl 即时完成）
  const dbg = await call('debug', {})
  ok(dbg.ok && dbg.data.running === 0 && dbg.data.waiters === 0,
    'waf 退避/重播种期间调度槽已释放 (running=' + dbg.data.running + ', waiters=' + dbg.data.waiters + ')')
  const r2 = await inflight
  ok(!r2.ok && /\[waf\]/.test(r2.error), '退避后重试仍 waf → 首轮外不再重播种，按 [waf] 报错')
}
{
  // cookie 走 header 且消毒：登录态请求的 Cookie 头含凭证、无引号/换行（注入面）
  // （旧断言「不进命令行/-H @-」随 shell 传输删除而消失——fetch 路径本就以 header 传递）
  const { call, shell } = await fresh([{ match: 'batch/quote', body: quoteBody('SH600519', 1) }], { '.xueqiu-login.json': JSON.stringify({ cookie: 'xq_a_token=SECRET_TOKEN_9f; u=42' }) })
  await call('watchlist.get', {})   // 触发 loadLogin 就绪（actQuote 不主动加载登录态）
  await call('quote', { symbols: 'SH600519' })
  const dataCmds = shell.calls.filter((c) => c.url.includes('batch/quote'))
  ok(dataCmds.every((c) => (c.init.headers.Cookie || '').includes('SECRET_TOKEN_9f')), '登录 cookie 经 Cookie 头传递')
  ok(dataCmds.every((c) => !/["\r\n]/.test(c.init.headers.Cookie || '')), 'Cookie 头已消毒（无引号/换行，防 header 注入）')
}
{
  // watchlist 200 上限：超限时 add 报错不再静默截断
  const many = []
  for (let i = 0; i < 200; i++) many.push('SH60' + String(100000 + i))
  const { call } = await fresh(undefined, { '.xueqiu-watchlist.json': JSON.stringify({ symbols: many }) })
  const r = await call('watchlist.add', { symbol: 'SH600519' })
  ok(!r.ok && /上限/.test(r.error), 'watchlist 200 上限前置拦截')
}
{
  // .bak 回退：主状态文件损坏（半截 JSON）时读 .bak 恢复
  const { call } = await fresh(undefined, {
    '.xueqiu-watchlist.json': '{"symbols":["SH6005",',
    '.xueqiu-watchlist.json.bak': '{"symbols":["SH600519"]}',
  })
  const r = await call('watchlist.get', {})
  ok(r.ok && r.data.symbols[0] === 'SH600519', '主文件半截损坏时回退 .bak（不回退默认列表）')
}
{
  // 身份切换缓存失效三连之 loadLogin 首载：匿名缓存不得跨身份复用
  const { call, shell } = await fresh([{ match: 'batch/quote', body: quoteBody('SH600519', 3) }], { '.xueqiu-login.json': JSON.stringify({ cookie: 'xq_a_token=FIRST_LOAD' }) })
  await call('quote', { symbols: 'SH600519' })   // 匿名期进缓存（login 未加载）
  await call('watchlist.get', {})                // 触发 loadLogin 首载（null→登录态，应 cache.clear）
  await call('quote', { symbols: 'SH600519' })   // 应重新打上游
  const ups = shell.calls.filter((c) => c.url.includes('batch/quote')).length
  ok(ups === 2, 'loadLogin 首载清缓存（quote 上游=' + ups + '，期望 2）')
}
{
  // 身份切换缓存失效三连之 logout：注销后缓存同样失效
  const { call, shell } = await fresh([{ match: 'batch/quote', body: quoteBody('SH600519', 4) }], { '.xueqiu-login.json': JSON.stringify({ cookie: 'xq_a_token=BEFORE_OUT' }) })
  await call('watchlist.get', {})
  await call('quote', { symbols: 'SH600519' })
  const r = await call('login.logout', {})
  ok(r.ok && r.data.loggedIn === false, 'login.logout 成功返回')
  await call('quote', { symbols: 'SH600519' })
  const ups = shell.calls.filter((c) => c.url.includes('batch/quote')).length
  ok(ups === 2, 'logout 清缓存（quote 上游=' + ups + '，期望 2）')
}
{
  // 注销写盘失败回滚：saveLogin 透传写错误 → logout 回滚内存身份并报错，
  // 磁盘旧 cookie 与内存保持一致（旧实现 saveLogin 吞错使回滚成为死代码，写失败时
  // 内存已清、磁盘残留 cookie，重启后"已注销身份复活"）
  const plugin = loadPlugin()
  const ctx = makeCtx({ files: { '.xueqiu-login.json': JSON.stringify({ cookie: 'xq_a_token=ROLLBACK1; u=7' }) } })
  let failWrites = false
  const origGet = ctx.get.bind(ctx)
  ctx.get = (name) => {
    const svc = origGet(name)
    if (name === 'fs' && failWrites && svc) return Object.assign({}, svc, { writeText: async () => { throw new Error('EIO: mock disk full') } })
    return svc
  }
  const call = await pluginApi(plugin, ctx)
  await call('watchlist.get', {})   // 触发 loadLogin 载入登录态
  failWrites = true
  const r = await call('login.logout', {})
  ok(!r.ok && /注销未完全生效/.test(r.error), '写盘失败时 logout 报可读错误 [' + String(r.error || '').slice(0, 60) + ']')
  const st = await call('login.status', {})
  ok(st.ok && st.data.loggedIn === true, '回滚后内存身份保留（与磁盘一致，不复活也不丢身份）')
  ok(ctx.__files['.xueqiu-login.json'].includes('ROLLBACK1'), '磁盘登录文件未被清空（写失败不动旧值）')
  failWrites = false
  const r2 = await call('login.logout', {})
  ok(r2.ok && r2.data.loggedIn === false, '磁盘恢复后 logout 成功')
  ok(!JSON.parse(ctx.__files['.xueqiu-login.json']).cookie, '成功注销后文件清空为 {}')
}
{
  // login.save 写盘失败降级：登录仍成功（会话内有效）但返回 persistWarning=true——
  // 静默降级会让磁盘上的旧账号 cookie 在重启后悄然复活，UI 需可见信号提示重新登录
  const plugin = loadPlugin()
  const ctx = makeCtx({
    files: { '.xueqiu-login.json': JSON.stringify({ cookie: 'xq_a_token=OLDACC; u=1' }) },
    fetch: scriptFetch([{ match: 'portfolio/list', body: '{"data":{"portfolios":[{"pid":-1}]}}' }]),
  })
  const origGet = ctx.get.bind(ctx)
  let failWrites = false
  ctx.get = (name) => {
    const svc = origGet(name)
    if (name === 'fs' && failWrites && svc) return Object.assign({}, svc, { writeText: async () => { throw new Error('EIO: mock disk full') } })
    return svc
  }
  const call = await pluginApi(plugin, ctx)
  failWrites = true
  const r = await call('login.save', { cookie: 'Cookie: xq_a_token=NEWACC; u=9' })
  ok(r.ok && r.data.loggedIn === true && r.data.persistWarning === true, '写盘失败时登录成功且带 persistWarning [' + JSON.stringify(r.data || {}).slice(0, 80) + ']')
  const st = await call('login.status', {})
  ok(st.ok && st.data.loggedIn === true, '会话内登录态有效（内存身份不回退）')
  ok(ctx.__files['.xueqiu-login.json'].includes('OLDACC'), '磁盘旧文件未被破坏性写入')
  failWrites = false
}
{
  // login.save 成功全链路：校验通过 → 登录态生效 + .bak 伴生文件生成 + 缓存失效
  const { call, shell, ctx } = await fresh([
    { match: 'portfolio/list', body: '{"data":{"portfolios":[{"pid":-1,"name":"全部"}]}}' },
    { match: 'batch/quote', body: quoteBody('SH600519', 5) },
  ])
  const cookie = 'Cookie: xq_a_token=NEWLOGIN; u=4242'
  const r = await call('login.save', { cookie })
  ok(r.ok && r.data.loggedIn === true, 'login.save 校验通过并生效')
  ok(ctx.__files['.xueqiu-login.json'] && ctx.__files['.xueqiu-login.json'].includes('NEWLOGIN'), '登录文件写入')
  ok(ctx.__files['.xueqiu-login.json.bak'] && ctx.__files['.xueqiu-login.json.bak'].includes('NEWLOGIN'), '登录 .bak 伴生文件生成（saveLogin 走 stateWrite）')
  const cmds = shell.calls.filter((c) => c.url.includes('portfolio/list'))
  ok(cmds.length >= 1 && cmds.every((c) => (c.init.headers.Cookie || '').includes('xq_a_token=NEWLOGIN')), '校验请求 cookie 走 Cookie 头')
}
{
  // waf 与登录态并存：带登录态遇 WAF 直接抛错不重播种（不白打播种 curl）
  const { call, shell } = await fresh([{ match: 'batch/quote', body: '<!DOCTYPE html><html>acw</html>' }], { '.xueqiu-login.json': JSON.stringify({ cookie: 'xq_a_token=UNDER_WAF' }) })
  await call('watchlist.get', {})
  const seedsBefore = shell.calls.filter((c) => /xueqiu\.com\/hq|www\.xueqiu\.com\/$/.test(c.url)).length   // watchlist.get 的云端同步可能自带播种（empty 链），以此为基线
  const r = await call('quote', { symbols: 'SH600519' })
  ok(!r.ok && /\[waf\]/.test(r.error), '登录态遇 WAF 报 [waf] 错误')
  const seedsAfter = shell.calls.filter((c) => /xueqiu\.com\/hq|www\.xueqiu\.com\/$/.test(c.url)).length
  ok(seedsAfter === seedsBefore, '登录态 WAF 不触发播种（增量=' + (seedsAfter - seedsBefore) + '，期望 0）')
}
{
  // 登录凭证权限收紧：saveLogin 落盘后发出 chmod 600（有 shell 且 fs 提供 processPath 时）
  // 主文件与 .bak 双目标都锁死（>=2 + 显式 .bak 断言——只查 >=1 时删掉 .bak 收紧代码测试仍过）
  // chmod 走 shell 服务（传输已无 shell，这里注入仅记录命令的记录器）
  const chmodCalls = []
  const plugin = loadPlugin()
  const ctx = makeCtx({
    files: { '.xueqiu-watchlist.json': WLSJ(['SH600519']) },
    fetch: scriptFetch([{ match: 'portfolio/list', body: '{"data":{"portfolios":[{"pid":-1}]}}' }]),
    shell: { resolve: (s) => s, run: async (spec) => { chmodCalls.push(spec.command); return { exitCode: 0, stdout: { text: '' }, stderr: { text: '' } } } },
  })
  const call = await pluginApi(plugin, ctx)
  await call('login.save', { cookie: 'Cookie: xq_a_token=CHMODME; u=1' })
  const chmods = chmodCalls.filter((c) => /chmod 600/.test(c))
  ok(chmods.length >= 2, '登录文件与 .bak 双双发出 chmod 600（calls=' + chmods.length + '）')
  ok(chmods.some((c) => /\.xueqiu-login\.json'/.test(c)), 'chmod 目标含登录主文件')
  ok(chmods.some((c) => /\.xueqiu-login\.json\.bak'/.test(c)), 'chmod 目标含登录 .bak（同内容备份不再 0644 落盘）')
}
{
  // actQuote 截断提示：超量符号返回 truncated 计数字段
  const syms = []
  for (let i = 0; i < 55; i++) syms.push('SH6000' + (100 + i))
  const { call } = await fresh([{ match: 'batch/quote', body: quoteBody('SH6000100', 1) }])
  const r = await call('quote', { symbols: syms })
  ok(r.ok && r.data.truncated === 5, 'actQuote 超量 55→50 返回 truncated=5')
}
{
  // actKline 空 symbol（纯非法字符剥除后为空）：立即空结果，不发上游请求
  const { call, shell } = await fresh([{ match: 'kline', body: '{"data":{}}' }])
  const r = await call('kline', { symbol: '!!!', period: 'day' })
  ok(r.ok && Array.isArray(r.data.rows) && r.data.rows.length === 0, 'kline 空 symbol 返回结构化空结果')
  ok(shell.calls.filter((c) => (c.url || '').includes('kline.json')).length === 0, '空 symbol 不发起上游 kline 请求')
}
{
  // cookie_expired 降级：登录态 400016 → 匿名重试（先 watchlist.get 触发 loadLogin——
  // 直接 quote 不会加载登录文件，旧测试的"登录态"实为匿名路径）
  let n = 0
  const { call } = await fresh([{ match: 'batch/quote', body: () => (n++ === 0 ? '{"error_code":400016,"error_description":"Cookie 失效"}' : quoteBody('SH600519', 7)) }], { '.xueqiu-login.json': JSON.stringify({ cookie: 'xq_a_token=bad' }) })
  await call('watchlist.get', {})   // 触发 loadLogin（portfolio mock 默认空响应 → 空云列表，不镜像）
  const r = await call('quote', { symbols: 'SH600519' })
  ok(r.ok && r.data.list[0].current === 7, 'cookie_expired 自动重试成功')
}
{
  // 登录态降级记忆（M6，2026-12-15）：首个请求触发 400016 降级后，冷却窗内的后续
  // 请求在 curl 层直接匿名优先——不再每请求先烧一次登录 cookie（旧行为第二次调用
  // 仍是 2 次上游：登录 400016 + 匿名重试；新行为 1 次）。
  // 上游按 stdin 中的登录 cookie 分支：带 xq_a_token=bad 的请求必 400016，匿名请求必成功——
  // 计数器分支无法区分"登录尝试"与"匿名尝试"（旧行为下第二次请求的登录尝试也会拿到 ok）。
  // 首请求(600519) = 登录400016 + 匿名成功 = 2 次；第二次请求换 symbol（绕开 quote TTL 缓存）：
  // 降级记忆生效 = 1 次，总 3；旧行为（无记忆，每请求先烧登录 cookie）总 4
  const shell = makeFakeFetch((url, init) => {
    const loginAttempt = Boolean(init && init.headers && init.headers.Cookie && init.headers.Cookie.indexOf('xq_a_token=bad') !== -1)
    return (url.indexOf('batch/quote') !== -1 && loginAttempt)
      ? { text: '{"error_code":400016,"error_description":"Cookie 失效"}' }
      : { text: quoteBody('X', 7) }
  })
  const plugin = loadPlugin()
  const ctx = makeCtx({ fetch: shell, files: { '.xueqiu-login.json': JSON.stringify({ cookie: 'xq_a_token=bad' }) } })
  const call = await pluginApi(plugin, ctx)
  await call('watchlist.get', {})   // 触发 loadLogin
  const r1 = await call('quote', { symbols: 'SH600519' })   // 首个请求：登录 400016 → 降级匿名重试成功
  ok(r1.ok && r1.data.list[0].current === 7, 'cookie_expired 自动重试成功')
  const r2 = await call('quote', { symbols: 'SH600036' })   // 换 symbol 绕开 TTL 缓存：冷却窗内应直接匿名一次成功
  ok(r2.ok && r2.data.list[0].current === 7, '冷却窗内第二次请求成功')
  const upstream = shell.calls.filter((c) => c.url.includes('batch/quote')).length
  ok(upstream === 3, '降级记忆生效（上游=3，旧行为 4）[实际 ' + upstream + ']')
}
{
  // seed_blocked 短路（P0-A）：匿名 + 播种失败（种子 URL 空响应）+ 400016 →
  // 不再空转重试 2 轮（旧行为共打 3 次上游），首轮即转译为可操作的 seed_blocked
  const { call, shell } = await fresh([{ match: 'batch/quote', body: () => '{"error_code":400016,"error_description":"Cookie 失效"}' }])
  const r = await call('quote', { symbols: 'SH600519' })
  ok(!r.ok && /seed_blocked|匿名 Cookie 获取失败/.test(r.error), 'seed_blocked 快速失败且文案含登录引导 [' + String(r.error || '').slice(0, 50) + ']')
  ok(shell.calls.filter((c) => c.url.includes('batch/quote')).length === 1, 'seed_blocked 不空转重试（上游=1，旧行为 3）')
}
{
  // rate_limited 退避后成功
  let n = 0
  const { call } = await fresh([{ match: 'batch/quote', body: () => (n++ === 0 ? '{"error_code":400017,"error_description":"请求过于频繁"}' : quoteBody('SH600519', 8)) }])
  const t0 = Date.now()
  const r = await call('quote', { symbols: 'SH600519' })
  ok(r.ok && Date.now() - t0 >= 1900, 'rate_limited 指数退避 >=2s 后重试成功')
}

console.log('== U2 watchlist 语义 ==')
{
  const { call, ctx } = await fresh([{ match: 'batch/quote', body: quoteBody('SH600519', 1) }])
  const r = await call('watchlist.get')
  ok(JSON.stringify(r.data.symbols) === JSON.stringify(['SH600519', 'SZ300750', 'SZ002594', 'SH601318', '00700', 'AAPL']), '无文件时返回默认列表')
  await call('watchlist.add', { symbol: 'TSLA' })
  ok(ctx.__files['.xueqiu-watchlist.json'].includes('TSLA'), 'add 持久化到文件')
  await call('watchlist.remove', { symbol: 'TSLA' })
  ok(!ctx.__files['.xueqiu-watchlist.json'].includes('TSLA'), 'remove 从文件移除')
  // add 幂等
  await call('watchlist.add', { symbol: 'TSLA' }); await call('watchlist.add', { symbol: 'TSLA' })
  const wl = JSON.parse(ctx.__files['.xueqiu-watchlist.json'])
  ok(wl.symbols.filter((s) => s === 'TSLA').length === 1, 'add 幂等(无重复)')
  // remove 不存在的 no-op
  const r2 = await call('watchlist.remove', { symbol: 'NOPE123' })
  ok(r2.ok && r2.data.symbols.length === wl.symbols.length, 'remove 不存在代码为 no-op')
}
{
  // 无效代码 add
  const { call } = await fresh([{ match: 'batch/quote', body: quoteBody('X', 1) }])
  await rejects(() => call('watchlist.add', { symbol: 'SH600519; rm -rf' }), /无效代码/, 'add 拒绝非法字符(命令注入防护)')
  await rejects(() => call('watchlist.add', { symbol: "x'x" }), /无效代码/, 'add 拒绝单引号')
}

console.log('== U3 云端同步 (mock) ==')
const PLSJ = (syms) => JSON.stringify({ error_code: 0, data: { stocks: [{ name: '全部', id: -1, pid: -1 }] } })
const STKSJ = (syms) => JSON.stringify({ error_code: 0, data: { stocks: syms.map((s) => ({ stock_symbol: s })) } })
{
  // 未登录: get 不触发任何云端请求
  const { call, shell } = await fresh([{ match: 'portfolio', body: PLSJ() }])
  await call('watchlist.get')
  ok(shell.calls.filter((c) => c.url.includes('portfolio')).length === 0, '未登录不触发云端同步')
}
{
  // 已登录 + 节流窗口内：不重复同步
  const files = { '.xueqiu-login.json': JSON.stringify({ cookie: 'xq_a_token=t; u=1' }), '.xueqiu-watchlist.json': JSON.stringify({ symbols: ['SH600519'], lastSyncAt: Date.now() }) }
  const { call, shell } = await fresh([{ match: 'portfolio', body: PLSJ() }], files)
  await call('watchlist.get')
  ok(shell.calls.filter((c) => c.url.includes('portfolio')).length === 0, '节流窗口内(10min)不同步')
}
{
  // 云端为准镜像：云端顺序变化 → 本地被镜像
  const files = { '.xueqiu-login.json': JSON.stringify({ cookie: 'xq_a_token=t; u=1' }), '.xueqiu-watchlist.json': WLSJ(['SH600519']) }
  const { call, shell, ctx } = await fresh([
    { match: 'portfolio/list', body: PLSJ() },
    { match: 'portfolio/stock/list', body: STKSJ(['SZ000001', 'SH600519']) },
  ], files)
  const r = await call('watchlist.get')
  ok(JSON.stringify(r.data.symbols) === JSON.stringify(['SZ000001', 'SH600519']), '云端顺序变化被镜像(云端为准)')
  const saved = JSON.parse(ctx.__files['.xueqiu-watchlist.json'])
  ok(saved.lastSyncAt > 0, '同步后 lastSyncAt 持久化')
}
{
  // 空云端结果不镜像清空
  const files = { '.xueqiu-login.json': JSON.stringify({ cookie: 'xq_a_token=t; u=1' }), '.xueqiu-watchlist.json': WLSJ(['SH600519']) }
  const { call } = await fresh([
    { match: 'portfolio/list', body: PLSJ() },
    { match: 'portfolio/stock/list', body: STKSJ([]) },
  ], files)
  const r = await call('watchlist.get')
  ok(JSON.stringify(r.data.symbols) === JSON.stringify(['SH600519']), '云端空结果不清空本地(防误删)')
}
{
  // 云端拉取抛错 → 静默，get 仍返回本地
  const files = { '.xueqiu-login.json': JSON.stringify({ cookie: 'xq_a_token=t; u=1' }), '.xueqiu-watchlist.json': WLSJ(['SH600519']) }
  const { call } = await fresh([{ match: 'portfolio', throws: true }], files)
  const r = await call('watchlist.get')
  ok(r.ok && r.data.symbols.length === 1, '同步失败静默(不影响 get)')
}
{
  // 手动 pull：未登录明确报错
  const { call } = await fresh([])
  await rejects(() => call('watchlist.pull'), /未登录/, 'pull 未登录报错')
}
{
  // 手动 pull 去重（P2）：同步成功且已拿到云端列表时不再二次拉取（旧实现无条件重拉 2 个请求）
  const files = { '.xueqiu-login.json': JSON.stringify({ cookie: 'xq_a_token=t; u=1' }), '.xueqiu-watchlist.json': WLSJ(['SH600519']) }
  const { call, shell } = await fresh([
    { match: 'portfolio/list', body: PLSJ() },
    { match: 'portfolio/stock/list', body: STKSJ(['SH600519']) },
  ], files)
  const r = await call('watchlist.pull')
  ok(r.ok && r.data.symbols.length === 1, 'pull 成功返回镜像列表')
  const pfCalls = shell.calls.filter((c) => c.url.includes('portfolio'))
  ok(pfCalls.length === 2, 'pull 单轮同步只打 2 个 portfolio 请求（list+stock/list，无重复） [' + pfCalls.length + ']')
}
{
  // 同步健康暴露（2026-12-23，"Cookie 失效后自选静默停更无提示"修正）：
  // maybeAutoSync 失败 → 错误记入 syncState 并随 watchlist.get.sync 暴露 + 落盘
  const files = { '.xueqiu-login.json': JSON.stringify({ cookie: 'xq_a_token=t; u=1' }), '.xueqiu-watchlist.json': WLSJ(['SH600519']) }
  const { call, ctx } = await fresh([
    { match: 'portfolio/list', throws: true },
    { match: 'portfolio/stock/list', body: STKSJ(['SH600519']) },
  ], files)
  const r = await call('watchlist.get')
  ok(r.data.sync && !r.data.sync.ok && /fetch 失败/.test(r.data.sync.error), '同步失败记入 sync.error 并随 watchlist.get 暴露 [' + (r.data.sync || {}).error + ']')
  const saved = JSON.parse(ctx.__files['.xueqiu-watchlist.json'])
  ok(saved.lastSyncError && saved.lastSyncFailAt > 0, '失败态落盘（冷启动后仍可见）')
  const r2 = await call('watchlist.get')   // 失败时 lastSyncAt 已推进 → 节流窗内不再重试
  ok(!r2.data.sync.ok, '节流窗内 sync 保持失败态（不误报恢复）')
}
{
  // 同步成功清空失败态并记 lastSyncOkAt
  const files = { '.xueqiu-login.json': JSON.stringify({ cookie: 'xq_a_token=t; u=1' }), '.xueqiu-watchlist.json': WLSJ(['SH600519']) }
  const { call, ctx } = await fresh([
    { match: 'portfolio/list', body: PLSJ() },
    { match: 'portfolio/stock/list', body: STKSJ(['SH600519']) },
  ], files)
  const r = await call('watchlist.get')
  ok(r.data.sync && r.data.sync.ok === true && !r.data.sync.error, '成功同步 → sync.ok=true 且无 error')
  const saved = JSON.parse(ctx.__files['.xueqiu-watchlist.json'])
  ok(saved.lastSyncOkAt > 0 && !saved.lastSyncError, '成功态落盘')
}
{
  // 注销清空同步健康：匿名态 maybeAutoSync 早退永远不会成功清错误，不清则
  // 已注销用户会在自选 tab 看到不属于自己的"云端自选同步失败"警告
  const files = { '.xueqiu-login.json': JSON.stringify({ cookie: 'xq_a_token=t; u=1' }), '.xueqiu-watchlist.json': WLSJ(['SH600519']) }
  const { call } = await fresh([{ match: 'portfolio', throws: true }], files)
  await call('watchlist.get')   // 失败态记入 syncState
  const out = await call('login.logout', {})
  ok(out.ok && out.data.loggedIn === false, '注销成功')
  const r = await call('watchlist.get')
  ok(r.data.sync && r.data.sync.ok === true && r.data.sync.error === '' && r.data.sync.loggedIn === false, '注销后 sync 归零（匿名不带旧身份失败态）')
}

console.log('== U4 登录校验 ==')
{
  const { call } = await fresh([])
  await rejects(() => call('login.save', { cookie: 'foo=bar' }), /xq_a_token/, '缺 xq_a_token 拒绝')
  await rejects(() => call('login.save', { cookie: 'Cookie: xq_a_token=abc' }), /无法访问雪球|校验/, '无网络(mock)时校验失败报错')
  const st = await call('login.status')
  ok(st.ok && st.data.loggedIn === false, '未登录 status=false')
}
{
  // 登录失效判定（2026-12-25 裁定）：废弃本地 JWT 过期预判——exp 与 xq_a_token 服务端
  // 有效性互不跟随（实证：JWT 2027 年到期但 token 已被上游拒绝"用户id无效"）。
  // expired 只认远端证据：云端自选同步失败且错误属 cookie 失效类。
  const mk = (payload) => { const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url'); return b({ alg: 'none' }) + '.' + b(payload) + '.' }
  // a) 本地 JWT 已过期但无服务端证据：不判失效（等首次同步给证据，不再双向误导）
  const files = { '.xueqiu-login.json': JSON.stringify({ cookie: 'xq_a_token=t; xq_id_token=' + mk({ uid: 42, cn: '测试', exp: Math.floor(Date.now() / 1000) - 100 }) }) }
  const { call } = await fresh([], files)
  const st = await call('login.status')
  ok(st.data.expired === false && st.data.loggedIn === true, '无服务端证据不判失效（JWT 预判已废弃）')
  const files2 = { '.xueqiu-login.json': JSON.stringify({ cookie: 'xq_a_token=t; xq_id_token=' + mk({ uid: 42, cn: '测试', exp: Math.floor(Date.now() / 1000) + 9999 }) }) }
  const c2 = await (async () => { const p = loadPlugin(); const cx = makeCtx({ files: files2 }); return pluginApi(p, cx) })()
  const st2 = await c2('login.status')
  // 排障防错位（v1.21.5）：status 必须暴露真实文件路径，避免"插件写 A、排查查 B"
  ok(typeof st2.data.path === 'string' && st2.data.path.includes('.xueqiu-login.json'), 'status 暴露登录文件真实路径 (' + st2.data.path + ')')
  // F1 已修复: 登录文件缺 uid/screen_name 字段时回退到 jwt 解码值（仅展示用途）
  ok(st2.data.loggedIn === true && st2.data.screenName === '测试' && st2.data.uid === 42, 'JWT 仅作展示回退: 中文昵称解码 + uid 回退')
  // b) 用户实证主场景：上游用非 400016 码拒绝登录 cookie（"用户id无效"）→
  //    classify 归入 cookie_expired → 同步失败落盘 → login.status 判失效
  const fakeUpstream = makeFakeFetch((url) => (url.indexOf('portfolio/list') !== -1)
    ? { text: '{"error_code":400019,"error_description":"用户id无效"}' }
    : { setCookie: ['xq_a_token=a; Path=/'] })
  const p3 = loadPlugin(); const cx3 = makeCtx({ fetch: fakeUpstream, files: { '.xueqiu-login.json': JSON.stringify({ cookie: 'xq_a_token=t' }) } })
  const c3 = await pluginApi(p3, cx3)
  await c3('watchlist.get', {})   // 触发 maybeAutoSync → 云端自选拉取被拒
  const saved = JSON.parse(cx3.__files['.xueqiu-watchlist.json'] || '{}')
  ok(/cookie_expired/.test(saved.lastSyncError || ''), '用户id无效归类 cookie_expired 并落盘 (' + (saved.lastSyncError || '').slice(0, 60) + ')')
  const st3 = await c3('login.status')
  ok(st3.data.expired === true && st3.data.loggedIn === false, '服务端拒绝(用户id无效)判失效')
  // c) 冷启动时序（review (a)1）：磁盘已落失效证据（历史 '[api] 用户id无效' 旧形态），
  //    冷启动不经过 watchlist.get 直接 login.status 也必须判失效；
  //    列表用"与默认 6 只完全相同"的边界值——同步健康回填已独立于列表采用条件
  const files4 = {
    '.xueqiu-login.json': JSON.stringify({ cookie: 'xq_a_token=t' }),
    '.xueqiu-watchlist.json': JSON.stringify({ symbols: ['SH600519', 'SZ300750', 'SZ002594', 'SH601318', '00700', 'AAPL'], lastSyncAt: Date.now() - 60000, lastSyncError: '[api] 用户id无效', lastSyncFailAt: Date.now() - 60000 })
  }
  const c4 = await (async () => { const p = loadPlugin(); const cx = makeCtx({ files: files4 }); return pluginApi(p, cx) })()
  const st4 = await c4('login.status')
  ok(st4.data.expired === true && st4.data.loggedIn === false, '冷启动直接 status：磁盘旧证据判失效（含默认列表边界）')
}

console.log('== U5 UI 状态 ==')
{
  const { call, ctx } = await fresh([])
  await call('ui.set', { dockH: 9999, badgeW: 5 })
  const r = await call('ui.get')
  ok(r.data.dockH === 1200 && r.data.badgeW === 120, 'dockH/badgeW 钳制到边界')
  await call('ui.set', { dockH: null, badgeW: null })
  const r2 = await call('ui.get')
  ok(r2.data.dockH === null && r2.data.badgeW === null, 'null 显式复位(不落入下限)')
  await call('ui.set', { badgePos: { x: 10, y: 20 } })
  ok(JSON.stringify((await call('ui.get')).data.badgePos) === JSON.stringify({ x: 10, y: 20 }), 'badgePos 持久化')
}

console.log('== U7 缓存淘汰（F4）==')
{
  // 容量上限：塞入超过 200 个不同 URL 的请求，debug 报告的 cacheKeys 应被钳在 200
  const plugin = loadPlugin()
  const shell2 = makeFakeFetch((url) => {
    const m = url.match(/symbol=([A-Za-z0-9_,]+)/)
    const syms = m ? m[1] : ''
    const n = syms.split(',').reduce((a, c) => a + c.charCodeAt(0), 0)
    return { text: quoteBody(syms.split(',')[0], n) }
  })
  const ctx = makeCtx({ fetch: shell2 })
  const call = await pluginApi(plugin, ctx)
  for (let i = 0; i < 230; i++) {
    const sym = 'SH6005' + String(i).padStart(3, '0')
    await call('quote', { symbols: sym })
  }
  const dbg = await call('debug')
  ok(dbg.data.cacheKeys <= 200, '缓存条目被钳在 200 以内 (' + dbg.data.cacheKeys + ')')
  // 条目仍可用：第一个请求的缓存已可能被淘汰，但最后一个必然在
  const r = await call('quote', { symbols: 'SH6005' + String(229).padStart(3, '0') })
  ok(r.ok, '淘汰后正常请求不受影响')
}

console.log('== U8 看门狗超时路径 ==')
{
  // fetch 挂起：假 fetch 永不返回（忽略 abort signal）。看门狗（测试接缝 400ms / 生产 30s）向调用方报错。
  // 槽位语义（并发不变式）：挂起请求诚实占槽、不再虚假释放——
  // 旧实现超时即 rel() 会放行下一个 waiter，而"判死"的请求仍在飞，瞬时并发
  // 突破上限 2；传输层持续挂死时每 30s 泄漏一个永不结算的请求（孤儿风暴）。
  // 本用例断言：① 调用方到点收 [timeout]；② 并发 2 的另一槽仍可出数（单次
  // 挂起不冻结管线）；③ 挂起槽位保持占用（running=1，修复前虚假归 0）。
  let hung = true
  const semiHungFetch = (url) => {
    if (hung && url.includes('batch/quote')) { hung = false; return new Promise(() => {}) }   // 首个数据请求挂死
    const text = url.includes('batch/quote') ? quoteBody('SH600519', 42) : ''
    return Promise.resolve({ text: async () => text, headers: { get: () => null, getSetCookie: () => [] } })
  }
  const plugin = loadPlugin()
  const ctx = makeCtx({ fetch: semiHungFetch })
  const call = await pluginApi(plugin, ctx)
  const t0 = Date.now()
  const r = await Promise.race([
    call('quote', { symbols: 'SH600519' }),
    new Promise((res) => setTimeout(() => res({ ok: false, error: 'TEST_TIMEOUT_8S' }), 8000)),
  ])
  const dt = Date.now() - t0
  const gateMs = Number(process.env.XQ_GATE_TIMEOUT_MS)
  ok(!r.ok && /timeout|请求超时/.test(r.error) && dt >= gateMs - 20 && dt < gateMs + 3600, '看门狗超时向调用方报错 (' + dt + 'ms, 预算 ' + gateMs + 'ms, ' + (r.error || '').slice(0, 40) + ')')
  // 另一并发槽仍可出数：单次挂起只占 2 槽之一，管线不整体冻结
  const r2 = await call('quote', { symbols: 'SZ300750' })
  ok(r2.ok && r2.data && r2.data.list.length === 1, '另一并发槽仍可出数（单次挂起不冻结管线）')
  // 挂起请求诚实占槽：running=1（修复前超时即虚假释放归 0，并发不变式被突破）
  const dbg = await call('debug')
  ok(dbg.ok && dbg.data.running === 1, '挂起请求诚实占槽不再虚假释放 (running=' + dbg.data.running + ')')
}

console.log('== U6 RPC 分发与安全 ==')
{
  const { call } = await fresh([{ match: 'batch/quote', body: quoteBody('SH600519', 1) }])
  const r = await call('nonsense', {})
  ok(!r.ok && /未知操作/.test(r.error), '未知 action 返回结构化错误')
  const proto = await call('constructor', { foo: 1 })
  ok(!proto.ok && /未知操作/.test(proto.error), '原型键(constructor)不绕过 dispatch 白名单')
  const ts = await call('toString', {})
  ok(!ts.ok && /未知操作/.test(ts.error), '原型键(toString)不绕过 dispatch 白名单')
  // quote 过滤非法 symbol
  const r2 = await call('quote', { symbols: 'SH600519,evil$code,00700' })
  ok(r2.ok, 'quote 混入非法代码不崩')
}
{
  // sanitize: undefined → null（JSON 序列化安全）
  const { call } = await fresh([{ match: 'batch/quote', body: JSON.stringify({ data: { items: [{ market: { status_id: 1 }, quote: { symbol: 'X' } }] } }) }])
  const r = await call('quote', { symbols: 'X' })
  ok(JSON.stringify(r.data.list[0]).includes('"current":null'), 'sanitize 把 undefined 转为 null')
}

console.log('== U9 回归合并（原 qa/regress-v1228.mjs + qa/vol-units.mjs 唯一保留项，2026-12-16 合并）==')
{
  // v1.22.8 回归（a-d + kline 白名单）：URL 级 makeFakeFetch 来自 qa/fixtures.mjs（支持 __throw 抛错语义）；
  // defaultRespond 响应表为本节专属，保留在本地
  function defaultRespond(url) {
    if (url.includes('xueqiu.com/hq') || url === 'https://www.xueqiu.com/') return { setCookie: ['xq_a_token=abc; Path=/', 'u=123; Path=/'] }
    if (url.includes('/chart/kline')) return { text: KLINE }
    if (url.includes('batch/quote')) return { text: stockJson({ items: [{ market: { status_id: 1 }, quote: { symbol: 'SH600519', name: '贵州茅台', current: 1700, percent: 1.2 } }] }) }
    if (url.includes('portfolio/list')) return { text: stockJson({ stocks: [{ name: '全部', id: -1, pid: -1 }], stocksList: [] }) }
    if (url.includes('portfolio/stock/list')) return { text: stockJson({ stocks: [] }) }
    return { text: stockJson({}) }
  }
  function makeLocal({ files, fetch: fake } = {}) {
    const plugin = loadPlugin()
    const ff = fake || makeFakeFetch(defaultRespond)
    const toolSpecs = []
    let handler = null
    globalThis.harness = {
      handle: (m, h) => { handler = h; return () => {} },
      registerTool: (_ctx, spec) => { toolSpecs.push(spec); return () => {} },
      defineTool: (s) => s,
    }
    const ctx = makeCtx({ files: files ? { ...files } : {}, fetch: ff })
    const prevFetch = globalThis.fetch
    globalThis.fetch = ctx.__fetch
    try { plugin.apply(ctx) } finally { if (prevFetch === undefined) delete globalThis.fetch; else globalThis.fetch = prevFetch }
    delete globalThis.harness
    const call = (action, args) => handler({ action, args: args === undefined ? {} : args })
    return { call, fetch: ff, toolSpecs, ctx }
  }
  // a. actUiGet tab 白名单（非法值/废弃值回退 market，合法值保留）
  {
    const { call } = makeLocal({ files: { '.xueqiu-ui-state.json': JSON.stringify({ tab: 'market', open: true }) } })
    await call('ui.set', { tab: '<script>' })
    let r = await call('ui.get')
    ok(r.ok === true && r.data.tab === 'market', 'a. ui.get tab=<script> 回退 market')
    await call('ui.set', { tab: 'xxx' })
    r = await call('ui.get')
    ok(r.ok === true && r.data.tab === 'market', 'a. ui.get tab=xxx 回退 market')
    await call('ui.set', { tab: 'hot' })
    r = await call('ui.get')
    ok(r.ok === true && r.data.tab === 'hot', 'a. 合法 tab=hot 保留')
  }
  // b. 网络抛错文案固定（不外泄 undici 内部细节）
  {
    const SENTINEL = 'LEAK_SENTINEL_x9q7'
    const ff = makeFakeFetch(() => ({ __throw: SENTINEL + ' details-of-tls-error' }))
    const { call } = makeLocal({ fetch: ff })
    const r = await call('quote', { symbols: 'SH600519' })
    ok(r.ok === false && /\[network\] fetch 失败$/.test(r.error || ''), 'b. 网络抛错文案固定为「[network] fetch 失败」[' + String(r.error || '').slice(0, 40) + ']')
    ok(!(r.error || '').includes(SENTINEL), 'b. 抛错 error 不含内部错误哨兵')
  }
  // c. maybeAutoSync 空云结果推进 lastSyncAt 并落盘、不清空本地
  {
    const sh = makeFakeFetch((url) => {
      if (url.includes('xueqiu.com/hq') || url === 'https://www.xueqiu.com/') return { setCookie: ['xq_a_token=abc; Path=/'] }
      if (url.includes('portfolio/list')) return { text: stockJson({ stocks: [{ name: '全部', id: -1, pid: -1 }], stocksList: [] }) }
      if (url.includes('portfolio/stock/list')) return { text: stockJson({ stocks: [] }) }
      return { text: stockJson({}) }
    })
    const before = Date.now()
    const { call, ctx } = makeLocal({
      files: {
        '.xueqiu-watchlist.json': JSON.stringify({ symbols: ['SH600519'], lastSyncAt: 0 }),
        '.xueqiu-login.json': JSON.stringify({ cookie: 'xq_a_token=tok; u=1', uid: 1, screenName: 't', savedAt: before - 1000 }),
      },
      fetch: sh,
    })
    const r = await call('watchlist.get')
    ok(r.ok === true && Array.isArray(r.data.symbols), 'c. 空云结果 watchlist.get 正常返回')
    let saved = null
    try { saved = JSON.parse(ctx.__files['.xueqiu-watchlist.json']) } catch (e) { /* 下方断言 */ }
    ok(!!saved && Number(saved.lastSyncAt) >= before, 'c. 落盘文件含更新的 lastSyncAt')
    ok(r.ok === true && r.data.symbols.length === 1 && r.data.symbols[0] === 'SH600519', 'c. 空云结果不清空本地列表')
  }
  // d. cloudWatchAdd/Delete 失败（抛错/错误体）不产生 unhandledRejection、本地操作仍成功
  {
    const sh = makeFakeFetch((url) => {
      if (url.includes('xueqiu.com/hq') || url === 'https://www.xueqiu.com/') return { setCookie: ['xq_a_token=abc; Path=/'] }
      if (url.includes('portfolio/stock/add.json') || url.includes('portfolio/stock/cancel.json')) return { __throw: 'boom portfolio write' }
      if (url.includes('portfolio/list')) return { text: stockJson({ stocks: [{ name: '全部', id: -1, pid: -1 }], stocksList: [] }) }
      if (url.includes('portfolio/stock/list')) return { text: stockJson({ stocks: [] }) }
      return { text: stockJson({}) }
    })
    let leaked = null
    const onLeak = (e) => { leaked = e }
    process.on('unhandledRejection', onLeak)
    const { call } = makeLocal({
      files: { '.xueqiu-login.json': JSON.stringify({ cookie: 'xq_a_token=tok; u=1', uid: 1, screenName: 't' }) },
      fetch: sh,
    })
    try {
      const r1 = await call('watchlist.add', { symbol: 'AAPL' })
      ok(r1.ok === true && r1.data.symbols.includes('AAPL'), 'd. 云端 add 抛错时本地 add 仍成功')
      const r2 = await call('watchlist.remove', { symbol: 'AAPL' })
      ok(r2.ok === true && !r2.data.symbols.includes('AAPL'), 'd. 云端 delete 抛错时本地 remove 仍成功')
      await new Promise((r) => setTimeout(r, 50))
      ok(leaked === null, 'd. 抛错路径无 unhandledRejection')
    } finally { process.off('unhandledRejection', onLeak) }
  }
  {
    const sh = makeFakeFetch((url) => {
      if (url.includes('xueqiu.com/hq') || url === 'https://www.xueqiu.com/') return { setCookie: ['xq_a_token=abc; Path=/'] }
      if (url.includes('portfolio/stock/add.json') || url.includes('portfolio/stock/cancel.json')) return { text: JSON.stringify({ error_code: 400016, error_description: 'cookie 过期' }) }
      if (url.includes('portfolio/list')) return { text: stockJson({ stocks: [{ name: '全部', id: -1, pid: -1 }], stocksList: [] }) }
      if (url.includes('portfolio/stock/list')) return { text: stockJson({ stocks: [] }) }
      return { text: stockJson({}) }
    })
    let leaked = null
    const onLeak = (e) => { leaked = e }
    process.on('unhandledRejection', onLeak)
    const { call } = makeLocal({
      files: { '.xueqiu-login.json': JSON.stringify({ cookie: 'xq_a_token=tok; u=1', uid: 1, screenName: 't' }) },
      fetch: sh,
    })
    try {
      const r = await call('watchlist.add', { symbol: 'TSLA' })
      ok(r.ok === true && r.data.symbols.includes('TSLA'), 'd. 云端 add 返回错误体时本地 add 仍成功')
      await new Promise((r2) => setTimeout(r2, 50))
      ok(leaked === null, 'd. 错误体路径无 unhandledRejection')
    } finally { process.off('unhandledRejection', onLeak) }
  }
  // （原 e 节 wrapToolSpec execute.call({}, undefined) 已删 2026-12-16：src/host/plugin.js 的
  // wrapToolSpec/raw execute 均不依赖 this（grep 'this.' 零命中），edge §7 工具层黑盒已覆盖更全）
  // kline 周期白名单（原 vol-units §2 唯一保留项）：URL 实证透传/兜底
  {
    const calls = []
    const sh = makeFakeFetch((url) => {
      calls.push(url)
      return url.includes('/chart/kline') ? { text: KLINE } : { text: stockJson({}) }
    })
    const { call } = makeLocal({ fetch: sh })
    async function klineUrl(period, symbol) {
      calls.length = 0
      await call('kline', { symbol: symbol, period: period, count: 10 })
      const u = (calls.find((c) => String(c).includes('/chart/kline')) || '')
      const m = String(u).match(/period=([a-z0-9]+)/)
      return m ? m[1] : '(未请求)'
    }
    ok((await klineUrl('week', 'SH600519')) === 'week', 'kline 合法周期 week 原样透传')
    ok((await klineUrl('1h', 'SH600036')) === 'day', "模型手滑 '1h' → 兜底 day（上游静默空数据）")
    ok((await klineUrl('decade', 'SZ000858')) === 'day', "垃圾周期 'decade' → 兜底 day")
    ok((await klineUrl('DAY', 'SZ300750')) === 'day', '大写 DAY → day（白名单大小写敏感）')
  }
}

console.log('\n' + (fail === 0 ? '✅' : '❌') + ` 单测: ${pass} passed, ${fail} failed`)
process.exit(fail === 0 ? 0 : 1)
