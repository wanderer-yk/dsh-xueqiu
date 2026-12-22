// qa/client-pure.mjs — client 纯逻辑层单测（P1-B）。运行: node qa/client-pure.mjs
// 直接 import src/client/{pure,poll,ui-store}.js（模块化反转后手写源即真 ESM，
// 标记区提取已退役）。背景：2200 行 client 曾零单测（历史复发 bug 全在 client 侧）。
import * as pure from '../src/client/pure.js'
import { makeIndexPoll } from '../src/client/poll.js'
import { makeUiStore } from '../src/client/ui-store.js'

let pass = 0, fail = 0
const settle = async () => { for (let i = 0; i < 6; i++) await Promise.resolve() }   // 等完 in-flight 清理链（all→notify→catch→clear）
function ok(cond, name, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name) }
  else { fail++; console.log('  ❌ ' + name + (detail ? '  >> ' + String(detail).slice(0, 160) : '')) }
}

const api = { ...pure, makeIndexPoll, makeUiStore }
const NAMES = 'pad2,fmt,fmtPct,fmtBig,fmtVol,fmtTime,fmtDay,colorOf,upColor,viewport,pageHidden,sessionState,aSession,hkSession,usSession,sessionsText,sessionOpenFor,klcNormRows,klcPrecision,klineStepFor,klineBeginFor,mergeNewsPage,makeIndexPoll,makeUiStore,badgeDimmed,maxQuoteTime'.split(',')
ok(NAMES.every((n) => typeof api[n] === 'function'), '模块直测导入全部 26 个函数')
// 真 ESM 链接哨兵（2026-12-16 复审）：gen-static 的拼接产物共享作用域，会掩盖
// "plugin.js import 了 pure.js 未 export 的符号"这类链接错误（INDEX_SET 曾中招）——
// 两条断言分别在真 ESM 下把 pure.js 与整条 client 依赖链各链接一遍
ok(api.INDEX_SET.SH000001 === true && api.INDEX_SET.SZ399001 === true && Array.isArray(api.INDEX_SYMBOLS), 'INDEX_SET/INDEX_SYMBOLS 导出可用（plugin.js import 依赖）')
try { await import('../src/client/plugin.js'); ok(true, 'plugin.js 真 ESM 链接冒烟（依赖链全量解析）') } catch (e) { ok(false, 'plugin.js 真 ESM 链接冒烟（依赖链全量解析）', e && e.message) }

console.log('== 徽章沉浸式淡出（badgeDimmed，2026-12-22）==')
const IDLE = pure.BADGE_DIM_IDLE_MS
ok(typeof IDLE === 'number' && IDLE >= 5000 && IDLE <= 60000, 'BADGE_DIM_IDLE_MS 是合理的毫秒数', IDLE)
ok(pure.badgeDimmed({ hovered: false, focused: false, dragging: false, sinceLeaveAt: 0 }, IDLE) === true, '离开满阈值 → 淡出')
ok(pure.badgeDimmed({ hovered: false, focused: false, dragging: false, sinceLeaveAt: 0 }, IDLE - 1) === false, '离开差 1ms 满阈值 → 不淡出')
ok(pure.badgeDimmed({ hovered: true, focused: false, dragging: false, sinceLeaveAt: 0 }, IDLE * 10) === false, 'hovered 持有 → 永不淡出')
ok(pure.badgeDimmed({ hovered: false, focused: true, dragging: false, sinceLeaveAt: 0 }, IDLE * 10) === false, '键盘焦点持有 → 永不淡出')
ok(pure.badgeDimmed({ hovered: false, focused: false, dragging: true, sinceLeaveAt: 0 }, IDLE * 10) === false, '拖拽持有 → 永不淡出')
ok(pure.badgeDimmed({ hovered: false, focused: false, dragging: false }, IDLE) === false, 'sinceLeaveAt 缺失（从未离开）→ 不淡出')
ok(pure.badgeDimmed({ hovered: false, focused: false, dragging: false, sinceLeaveAt: NaN }, IDLE) === false, 'sinceLeaveAt 非数 → 不淡出')
ok(pure.badgeDimmed(null, IDLE) === false, '空状态 → 不淡出（防御）')

console.log('== 行情数据时间（maxQuoteTime，2026-12-22）==')
ok(pure.maxQuoteTime([{ timestamp: 100 }, { timestamp: 300 }, { timestamp: 200 }]) === 300, '取最大 time')
ok(pure.maxQuoteTime([{ symbol: 'SH000001' }, { timestamp: NaN }]) === null, '缺 time/NaN → null')
ok(pure.maxQuoteTime([]) === null && pure.maxQuoteTime(null) === null && pure.maxQuoteTime('x') === null, '空/非数组 → null')
ok(pure.maxQuoteTime([{ timestamp: -5 }]) === -5, '负毫秒（异常数据）原样返回，不做二次加工')

console.log('== 格式化 ==')
ok(api.pad2(3) === '03' && api.pad2(12) === '12' && api.pad2(0) === '00', 'pad2 补零')
ok(api.fmt(null) === '--' && api.fmt(undefined) === '--' && api.fmt('') === '--', 'fmt 空值 → --')
ok(api.fmt('abc') === '--' && api.fmt(NaN) === '--', 'fmt 非数值 → --')
ok(api.fmt(1234.5678) === '1234.57' && api.fmt(1234.5678, 3) === '1234.568' && api.fmt(5, 0) === '5', 'fmt 精度（默认2/指定3/0）')
ok(api.fmtPct(1.234) === '+1.23%' && api.fmtPct(-0.5) === '-0.50%' && api.fmtPct(0) === '+0.00%', 'fmtPct 符号与精度')
ok(api.fmtPct(null) === '--', 'fmtPct 空值')
ok(api.fmtBig(1.5e8) === '1.50亿' && api.fmtBig(-12345) === '-1.23万' && api.fmtBig(999) === '999', 'fmtBig 亿/万/原值（负数走绝对值档位）')
ok(api.fmtVol(1000000, 'SH600519') === '1.00万手', 'fmtVol A股 ÷100 转手')
ok(api.fmtVol(1000000, '00700') === '100.00万股' && api.fmtVol(1000000, 'AAPL') === '100.00万股', 'fmtVol 港美股按股')
ok(api.fmtVol(550, 'SZ300750') === '6手', 'fmtVol A股零头四舍五入（5.5手→6手）')
ok(api.fmtVol(null, 'SH600519') === '--' && api.fmtVol('x', 'SH600519') === '--', 'fmtVol 空值/非法')
// 市场感知细则（原 vol-units §1 唯一保留项，2026-12-16 合并）：雪球 volume 全市场为「股」
ok(api.fmtVol(33102261000, 'SH000001') === '3.31亿手', 'fmtVol A股指数 331亿股 → 亿手')
ok(api.fmtVol(950, 'SH600519') === '10手', 'fmtVol A股 950股 → 10手（整手显示）')
ok(api.fmtVol(1450472, 'sz600519') === '1.45万手', 'fmtVol 小写前缀同样识别 A股')
ok(api.fmtVol(1450472, 'BJ430047') === '1.45万手', 'fmtVol 北交所同样 ÷100')
ok(api.fmtVol(4687681500, 'AAPL') === '46.88亿股', 'fmtVol 美股大量 → 亿股')
ok(api.fmtVol(5000, 'TSLA') === '5000股', 'fmtVol 美股小量 → 股')
ok(api.fmtVol(0, 'SH600519') === '0手', 'fmtVol 0 → 0手')
ok(api.fmtVol(1450472, '') === '145.05万股', 'fmtVol 无 symbol 上下文 → 按股（保守不 ÷100）')
const TS = new Date(2026, 9, 22, 8, 5, 9).getTime()   // 本地时区构造，确定性
ok(api.fmtTime(TS) === '08:05:09', 'fmtTime 数字时间戳')
ok(api.fmtTime(String(TS)) === '08:05:09', 'fmtTime 字符串数字时间戳（NewsTab 兼容路径）')
ok(api.fmtTime('garbage') === '--:--:--', 'fmtTime 无效输入不产生 NaN:NaN:NaN')
ok(api.fmtTime(0) === '' && api.fmtTime(null) === '', 'fmtTime falsy 返回空串')
ok(api.fmtDay(new Date(2026, 9, 22, 23, 59).getTime()) === '2026-10-22', 'fmtDay 本地日期')
ok(api.fmtDay(0) === '', 'fmtDay falsy')
ok(api.colorOf(1) === 'xq-up' && api.colorOf(-1) === 'xq-down' && api.colorOf(0) === 'xq-flat' && api.colorOf(null) === 'xq-flat', 'colorOf 四态')
ok(api.upColor(true) !== api.upColor(false), 'upColor 两态')
ok(api.pageHidden() === false, 'pageHidden 无 document 环境返回 false（不抛）')
ok(api.viewport() === null, 'viewport 无 window 环境返回 null（不抛）')

console.log('== 交易时段（注入时钟，确定性）==')
// 2026-10-22 是周四；CST=UTC+8，用 UTC 构造本地钟点
const d = (h, m, day = 22) => new Date(Date.UTC(2026, 9, day, h - 8, m))
const ASEG = [[570, 690], [780, 900]], ALUNCH = [690, 780]
ok(api.sessionState('Asia/Shanghai', ASEG, ALUNCH, d(9, 30)) === '盘中', 'A股 9:30 盘中')
ok(api.sessionState('Asia/Shanghai', ASEG, ALUNCH, d(11, 30)) === '午休', 'A股 11:30 午休边界')
ok(api.sessionState('Asia/Shanghai', ASEG, ALUNCH, d(13, 0)) === '盘中', 'A股 13:00 午后开盘')
ok(api.sessionState('Asia/Shanghai', ASEG, ALUNCH, d(15, 0)) === '休市', 'A股 15:00 收盘')
ok(api.sessionState('Asia/Shanghai', ASEG, ALUNCH, d(9, 0)) === '盘前', 'A股 9:00 盘前')
ok(api.sessionState('Asia/Shanghai', ASEG, ALUNCH, d(10, 0, 24)) === '休市', '周六休市（2026-10-24）')
ok(api.sessionState('Bad/Zone', ASEG, ALUNCH, d(10, 0)) === '', '坏时区返回空串（不抛）')
ok(api.aSession(d(10, 0)) === '盘中' && api.aSession(d(12, 0)) === '午休', 'aSession 时间注入透传')
ok(api.sessionsText(d(10, 0)).includes('A股盘中'), 'sessionsText 组合文案')
// 2026-10-22 港股与 A 股同偏移（UTC+8）；美股尚在 EDT（UTC-4）
ok(api.hkSession(d(10, 0)) === '盘中', '港股 10:00 盘中')
ok(api.sessionOpenFor('SH600519', { current: true }) === true && api.sessionOpenFor('SH600519', { current: false }) === false, 'A股开市跟随 aOpenRef（真实 status）')
ok(api.sessionOpenFor('00700', null, d(10, 0)) === true, '港股代码退回时区推算（盘中）')
ok(api.sessionOpenFor('AAPL', null, d(22, 0)) === true, '美股代码退回时区推算（22:00 CST=10:00 EDT 盘中）')

console.log('== K线行归一化/精度 ==')
ok(api.klcNormRows([{ timestamp: 5, close: 1 }]).length === 1 && api.klcNormRows([{ timestamp: 5, close: 1 }])[0].timestamp === 5, '已有 timestamp 原样保留')
ok(api.klcNormRows([{ time: '2026-10-22T10:00:00', close: 2 }])[0].timestamp > 0, 'ISO time 补 timestamp')
ok(api.klcNormRows([{ time: 'garbage' }, { close: 1 }]).length === 0, '无有效时间行被过滤')
ok(api.klcPrecision([], 3) === 3 && api.klcPrecision([{ close: 1 }], 4) === 4, 'precision hint 优先')
ok(api.klcPrecision([{ close: 12.34567 }]) === 4, '末根小数位钳制上限 4')
ok(api.klcPrecision([{ close: '1234.5' }]) === 1 && api.klcPrecision([{ close: '1234' }]) === 2 && api.klcPrecision([]) === 2, 'precision 默认与推导')

console.log('== makeIndexPoll（依赖全注入）==')
{
  // T1: 首订阅拉取 / in-flight 去重 / 双订阅通知 / 晚到回放 / 末位退订清理
  const st = { calls: 0, resolve: null, ticks: [], visFns: [], stopped: 0, visOff: 0, clock: 1000, hidden: false }
  const subscribe = api.makeIndexPoll({
    call: () => { st.calls++; return new Promise((r) => { st.resolve = r }) },
    symbols: ['A'],
    interval: (fn) => { st.ticks.push(fn); return () => { st.stopped++ } },
    hidden: () => st.hidden,
    now: () => st.clock,
    listenVis: (fn) => { st.visFns.push(fn); return () => { st.visOff++ } },
  })
  const got = []
  const un1 = subscribe((list, status) => got.push(['a', list, status]))
  ok(st.calls === 1, '首订阅立即拉取')
  const un2 = subscribe(() => got.push(['b']))
  ok(st.calls === 1, '未决期间第二订阅共享 in-flight（去重）')
  st.resolve({ list: [{ symbol: 'X1' }, { symbol: 'X2' }], status: 5 })
  await settle()
  ok(got.filter((x) => x[0] === 'a').length === 1 && got.filter((x) => x[0] === 'b').length === 1, '两订阅者均被通知（含 status）')
  ok(got[0][1].length === 2 && got[0][2] === 5, '通知载荷为 list+status')
  let replayed = 0
  const un3 = subscribe(() => replayed++)
  ok(replayed === 1, '晚到订阅者收到缓存回放')
  un1(); un2(); un3()
  ok(st.stopped === 1 && st.visOff === 1, '末位退订停表+摘除可见性监听')
  ok(st.ticks.length === 1, '定时器只建一次')
}
{
  // T2: tick 隐藏门 / vis 回前台过期刷新（5s 节流）
  const st = { calls: 0, resolve: null, tick: null, vis: null, clock: 1000, hidden: false }
  const subscribe = api.makeIndexPoll({
    call: () => { st.calls++; return new Promise((r) => { st.resolve = r }) },
    symbols: ['A'],
    interval: (fn) => { st.tick = fn; return () => {} },
    hidden: () => st.hidden,
    now: () => st.clock,
    listenVis: (fn) => { st.vis = fn; return () => {} },
  })
  const un = subscribe(() => {})
  st.resolve({ list: [], status: 5 }); await settle()
  st.clock = 2000
  st.tick(); st.resolve({ list: [], status: 5 }); await settle()
  ok(st.calls === 2, '可见时 tick 正常拉取')
  st.hidden = true
  st.tick()
  ok(st.calls === 2, '页面隐藏时 tick 不拉取')
  st.hidden = false   // 回前台
  st.clock = 7001   // at=2000，间隔 >5s：回前台应刷新
  st.vis()
  ok(st.calls === 3, '回前台且数据过期(>5s)触发刷新')
  st.calls = 0; st.clock = 7200   // 数据刚刷新(at=7001)：5s 节流内不再拉
  st.vis()
  ok(st.calls === 0, '回前台 5s 节流内不重复拉取')
  un()
}
{
  // T3: 失败静默 + 下轮 tick 重试（in-flight 已清）
  const st = { calls: 0, tick: null }
  const subscribe = api.makeIndexPoll({
    call: () => { st.calls++; return Promise.reject(new Error('boom')) },
    symbols: ['A'],
    interval: (fn) => { st.tick = fn; return () => {} },
    hidden: () => false,
    now: () => 1000,
    listenVis: () => () => {},
  })
  const un = subscribe(() => {})
  await settle()
  ok(st.calls === 1, '失败静默（不抛未捕获异常）')
  st.tick()
  ok(st.calls === 2, '失败后 inflight 已清，下轮 tick 重试')
  un()
}
{
  // T4: 动态符号表 getSymbols + 分片 + 去重排序（P3）
  const st = { calls: [], resolvers: [] }
  const symbolsRef = { list: ['B', 'A', 'B', 'C'] }
  const subscribe = api.makeIndexPoll({
    call: (action, args) => { st.calls.push(args.symbols); return new Promise((r) => st.resolvers.push(r)) },
    getSymbols: () => symbolsRef.list,
    chunkSize: 2,
    interval: (fn) => () => {},
    hidden: () => false,
    now: () => 1000,
    listenVis: () => () => {},
  })
  const got = []
  const un = subscribe((list) => got.push(list.map((q) => q.symbol)))
  await settle(); await Promise.resolve()
  ok(JSON.stringify(st.calls) === JSON.stringify([['B', 'A'], ['C']]), 'getSymbols 去重保序 + 按 chunkSize=2 分片（排序由调用方 getSymbols 负责）', JSON.stringify(st.calls))
  st.resolvers.forEach((r) => r({ list: st.calls.flat().map((s) => ({ symbol: s, current: 1 })), status: 5 }))
  await settle()
  ok(JSON.stringify(got[0]) === JSON.stringify(['B', 'A', 'C']), '多片结果去重拼接通知订阅者', JSON.stringify(got[0]))
  un()
}
{
  // T4b: trigger() 数据集变化立即拉取（不依赖 ticker 推进）
  const st = { calls: 0, tick: null }
  const subscribe = api.makeIndexPoll({
    call: () => { st.calls++; return Promise.resolve({ list: [{ symbol: 'A', current: 1 }], status: 5 }) },
    symbols: ['A'],
    interval: (fn) => { st.tick = fn; return () => {} },
    hidden: () => false,
    now: () => 1000,
    listenVis: () => () => {},
  })
  const un = subscribe(() => {})
  ok(st.calls === 1, '订阅即拉取（前置）')
  await settle()   // 等首次拉取结算（inflight 清理），否则 trigger 被去重挡下
  subscribe.trigger()
  ok(st.calls === 2, 'trigger() 立即拉取（无 inflight 时）')
  // in-flight 期间 trigger 不再静默丢弃：标记 pending，结算后自动补拉（P3 水合时序）
  subscribe.trigger()
  subscribe.trigger()   // 重复标记合并为一次补拉
  await settle()
  ok(st.calls === 3, 'in-flight 期间 trigger → 结算后补拉一次（pending 合并）')
  un()
}
{
  // T5: 休市节流——status 非 5/6 时 tick 间隔 <closedGapMs 不拉取；开市每 tick 都拉（P3）
  const st = { calls: 0, tick: null, clock: 1000, resolve: null, status: 5 }
  let pending = null
  const subscribe = api.makeIndexPoll({
    call: () => { st.calls++; return new Promise((r) => { st.resolve = r }) },
    symbols: ['A'],
    interval: (fn) => { st.tick = fn; return () => {} },
    hidden: () => false,
    now: () => st.clock,
    listenVis: () => () => {},
  })
  const un = subscribe(() => {})
  st.resolve({ list: [{ symbol: 'A' }], status: 5 }); await settle()
  st.clock = 20000
  st.tick(); st.resolve({ list: [{ symbol: 'A' }], status: 8 }); await settle()
  ok(st.calls === 2, '开市每 tick 都拉取（status=5）')
  st.clock = 21000   // 距上次拉取仅 1s，status=8（休市）
  st.tick()
  ok(st.calls === 2, '休市节流：间隔 <60s 不拉取')
  st.clock = 81000   // >60s
  st.tick(); st.resolve({ list: [{ symbol: 'A' }], status: null }); await settle()
  ok(st.calls === 3, '休市间隔满 60s 恢复拉取')
  st.clock = 81500   // 上次拉取 status=null（未知）→ 同样按休市节流（2026-12-15 审查 F11：
  st.tick()          // 未知时满速空转只会加大风控面；旧行为"null 不节流"已废弃）
  ok(st.calls === 3, 'status 未知（null）也节流：间隔 <60s 不拉取')
  st.clock = 141500  // >60s → 恢复拉取
  st.tick(); st.resolve({ list: [{ symbol: 'A' }], status: null }); await settle()
  ok(st.calls === 4, 'status 未知间隔满 60s 恢复拉取')
  un()
}

console.log('== makeUiStore ==')
{
  let persists = 0
  const ui = api.makeUiStore(() => persists++)
  let notified = 0
  const un = ui.subscribe(() => notified++)
  ui.set({ tab: 'hot' })
  ok(ui.tab === 'hot' && notified === 1, 'set 更新并通知')
  ok(ui.tabTouched === true && ui.openTouched === undefined, 'tab 触碰标记（open 未触碰）')
  ui.set({ tab: 'hot' })
  ok(notified === 1 && persists === 0, '同值 set 不通知不落盘')
  ui.set({ open: true })
  ok(persists === 1, 'open 翻转即时 persist（v1.22.11 修复的语义保持）')
  ui.set({ badgePos: { x: 1, y: 2 } })
  ok(persists === 1, '非 open 变更不即时 persist（防抖归调用方）')
  const notifiedBeforeUn = notified
  un()
  ui.set({ open: false })
  ok(notified === notifiedBeforeUn, '退订后不再通知')
}

console.log('== K线前插 begin / 快讯翻页合并（2026-12-15 下沉）==')
{
  // 步长表：day 回退一个周期；month 特判 20 天（锚点滚动 gap 可小至 21 天）；未知周期兜底 day
  ok(api.klineStepFor('day') === 864e5 && api.klineStepFor('5m') === 3e5, 'klineStepFor 周期→毫秒')
  ok(api.klineStepFor('month') === 1728e6, 'month 步长 = 一个自然月（1728e6）')
  ok(api.klineStepFor('bogus') === 864e5, '未知周期兜底 day 步长')
  const DAY = 864e5
  ok(api.klineBeginFor('day', DAY * 100 + 500) === DAY * 99 + 500, 'begin = 最早一根回退一个步长（inclusive 语义）')
  ok(api.klineBeginFor('day', 100) === 0, '回退后钳到 ≥0（历史不足一个步长）')
  ok(api.klineBeginFor('day', 0) === 0 && api.klineBeginFor('day', undefined) === 0, '空缓冲（0/undefined）返回 0 → 调用方跳过前插')
  ok(api.klineBeginFor('month', 5e12) === 5e12 - 1728e6, 'month 用自然月步长（20 天判别见 plugin.js 注释）')
}
{
  // mergeNewsPage：按 id 去重保序 + 触底判定 + 500 截断
  const cur = [{ id: 1 }, { id: 2 }]
  const r1 = api.mergeNewsPage(cur, [{ id: 3 }, { id: 1 }, { id: 4 }])
  ok(r1.hasMore && r1.list.length === 4 && r1.list.map((x) => x.id).join() === '1,2,3,4', '去重保序合并')
  const r2 = api.mergeNewsPage(cur, [{ id: 1 }, { id: 2 }])
  ok(!r2.hasMore && r2.list === cur, '整页已见 → hasMore=false 且列表引用不变（不重置渲染）')
  const big = Array.from({ length: 600 }, (_, i) => ({ id: 1000 + i }))
  const r3 = api.mergeNewsPage([{ id: 0 }], big)
  ok(r3.list.length === 500 && r3.list[0].id === 1100, '尾部截断 500 条（防长翻页无上限累积）')
  const r4 = api.mergeNewsPage(cur, null)
  ok(!r4.hasMore && r4.list.length === 2, 'incoming 非数组（上游异常）安全降级')
  const r5 = api.mergeNewsPage(cur, [{ id: 9 }], 3)
  ok(r5.list.length === 3, 'cap 参数可覆盖（当前调用传 500）')
}

console.log('\n' + (fail === 0 ? '✅' : '❌') + ` client-pure: ${pass} passed, ${fail} failed`)
process.exit(fail === 0 ? 0 : 1)
