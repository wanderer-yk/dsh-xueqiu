// src/client/pure.js — 纯逻辑层：格式化 / 交易时段 / 视口与可见性 / K线行归一。
// 不触碰 React/host/call 等运行时符号；qa/client-pure.mjs 直接 import 直测
// （历史：2200 行单文件 client 曾零单测——评审认定 client 侧测试真空是最大 QA 缺口，
// 先以标记区提取过渡，模块化反转后退役为直接导入）。
export function pad2(n) { return n < 10 ? '0' + n : String(n) }

export function fmt(v, d) {
  if (v === null || v === undefined || v === '') return '--'
  const n = Number(v)
  if (!isFinite(n)) return '--'
  const digits = (d === undefined) ? 2 : d
  return n.toFixed(digits)
}

export function fmtPct(v) {
  if (v === null || v === undefined) return '--'
  const n = Number(v)
  if (!isFinite(n)) return '--'
  return (n >= 0 ? '+' : '') + n.toFixed(2) + '%'
}

export function fmtBig(v) {
  if (v === null || v === undefined) return '--'
  const n = Number(v)
  if (!isFinite(n)) return '--'
  if (Math.abs(n) >= 1e8) return (n / 1e8).toFixed(2) + '亿'
  if (Math.abs(n) >= 1e4) return (n / 1e4).toFixed(2) + '万'
  return String(n)
}

// 雪球 volume 字段全市场均为「股」（实证：amount/volume ≈ price，含A股/港/美/ETF/指数，
// quote/kline/minute 三接口一致）。A股口径按 1手=100股 换算显示；港/美直接以股计。
export function fmtVol(v, symbol) {
  if (v === null || v === undefined) return '--'
  const n = Number(v)
  if (!isFinite(n)) return '--'
  const cn = /^(SH|SZ|BJ)/i.test(String(symbol || ''))
  const lots = cn ? n / 100 : n
  const unit = cn ? '手' : '股'
  if (lots >= 1e8) return (lots / 1e8).toFixed(2) + '亿' + unit
  if (lots >= 1e4) return (lots / 1e4).toFixed(2) + '万' + unit
  return (cn ? String(Math.round(lots)) : String(lots)) + unit
}

export function fmtTime(ts) {
  if (!ts) return ''
  // 兼容毫秒数字与可解析字符串（NewsTab created_at 两形态）；无效输入显示 '--' 而非 NaN:NaN:NaN
  const d = new Date(typeof ts === 'number' ? ts : /^\d+$/.test(String(ts)) ? Number(ts) : Date.parse(ts))
  if (isNaN(d.getTime())) return '--:--:--'
  return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds())
}

// fmtFullDay 曾与 fmtDay 逐字节相同（评审发现的重复定义），已合并
export function fmtDay(ts) {
  if (!ts) return ''
  const d = new Date(Number(ts))
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate())
}

export function colorOf(pct) {
  if (pct === null || pct === undefined) return 'xq-flat'
  const n = Number(pct)
  if (n > 0) return 'xq-up'
  if (n < 0) return 'xq-down'
  return 'xq-flat'
}

export function upColor(up) { return up ? 'var(--dsw-alias-state-error-primary)' : 'var(--dsw-alias-state-success-primary)' }

export function viewport() {
  try { if (typeof window !== 'undefined' && window.innerWidth) return { w: window.innerWidth, h: window.innerHeight } } catch (e) { /* ignore */ }
  try { if (typeof document !== 'undefined' && document.documentElement && document.documentElement.clientWidth) return { w: document.documentElement.clientWidth, h: document.documentElement.clientHeight } } catch (e) { /* ignore */ }
  return null
}

export function pageHidden() {
  try { return typeof document !== 'undefined' && document.hidden } catch (e) { return false }
}

// 交易时段：本地 Intl 时区判定（不含节假日，仅供参考）
// segs: [[开盘分,收盘分],...]；lunch: [午休起,午休止]（可选）；nowDate 可注入（测试确定性）
export function sessionState(tz, segs, lunch, nowDate) {
  try {
    var now = nowDate || new Date()
    var f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour12: false, weekday: 'short', hour: '2-digit', minute: '2-digit' })
    var p = {}
    f.formatToParts(now).forEach(function (x) { p[x.type] = x.value })
    if (p.weekday === 'Sat' || p.weekday === 'Sun') return '休市'
    var h = parseInt(p.hour, 10) % 24
    var cur = h * 60 + parseInt(p.minute, 10)
    var inSess = segs.some(function (s) { return cur >= s[0] && cur < s[1] })
    if (inSess) return '盘中'
    if (lunch && cur >= lunch[0] && cur < lunch[1]) return '午休'
    return cur < segs[0][0] ? '盘前' : '休市'
  } catch (e) { return '' }
}

export function aSession(nowDate) { return sessionState('Asia/Shanghai', [[570, 690], [780, 900]], [690, 780], nowDate) }

export function hkSession(nowDate) { return sessionState('Asia/Hong_Kong', [[570, 720], [780, 960]], [720, 780], nowDate) }

export function usSession(nowDate) { return sessionState('America/New_York', [[570, 960]], null, nowDate) }

export function sessionsText(nowDate) {
  var a = aSession(nowDate), hk = hkSession(nowDate), us = usSession(nowDate)
  if (!a && !hk && !us) return ''
  return [a && 'A股' + a, hk && '港股' + hk, us && '美股' + us].filter(Boolean).join(' · ')
}

// 按标的代码判所属市场是否开市：SH/SZ/BJ → A股真实 status；4-5 位纯数字 → 港股；其余 → 美股。
// 港美股无共享状态源退回时区推算（假日空转可接受：数据不变，仅多几个被 TTL 吞掉的请求）。
export function sessionOpenFor(symbol, aOpenRef, nowDate) {
  if (/^(SH|SZ|BJ)/.test(symbol)) return !!(aOpenRef && aOpenRef.current)
  if (/^[0-9]{4,5}$/.test(symbol)) return hkSession(nowDate) === '盘中'
  return usSession(nowDate) === '盘中'
}

// K线行归一化：面板行为 {timestamp(ms),open,high,low,close,volume}；卡片行为 {time(ISO),...} → 补 timestamp
export function klcNormRows(rows) {
  return (rows || []).map(function (r) {
    if (r.timestamp) return r
    const t = r.time ? Date.parse(r.time) : NaN
    return Object.assign({}, r, { timestamp: isNaN(t) ? 0 : t })
  }).filter(function (r) { return r.timestamp > 0 })
}

export function klcPrecision(rows, hint) {
  if (hint != null) return hint
  try {
    const s = String(rows.length ? rows[rows.length - 1].close : '')
    const d = (s.split('.')[1] || '').length
    return Math.max(0, Math.min(4, d || 2))
  } catch (e) { return 2 }
}

// ---------- K线历史前插 / 快讯翻页（2026-12-15 从 plugin.js 下沉，可单测的纯决策） ----------

// K线周期 → 相邻 bar 最小间隔（ms）。month 锚点实时滚动、与上一根 gap 可小至 21 天，
// 故步长取 20 天（< 任何可能 gap，见 plugin.js dataLoader 注释的 inclusive 语义判别）
const KLINE_STEP = { '1m': 6e4, '5m': 3e5, '15m': 9e5, '30m': 18e5, '60m': 36e5, day: 864e5, week: 6048e5, month: 1728e6 }
export function klineStepFor(period) { return KLINE_STEP[period] || 864e5 }

// 前插请求的 begin：最早一根时间戳回退一个安全步长（上游 inclusive 语义），钳到 ≥0；
// 无最早时间戳（空缓冲）返回 0（调用方跳过前插）
export function klineBeginFor(period, earliestTs) {
  const raw = Number(earliestTs) || 0
  if (!raw) return 0
  return Math.max(0, raw - klineStepFor(period))
}

// 快讯翻页合并：按 id 去重保序 + 尾部截断（cap 防长翻页无上限累积）。
// 返回 { list, hasMore }——hasMore=false 表示整页全是已见条目（触底）
export function mergeNewsPage(current, incoming, cap) {
  const seen = {}
  const cur = Array.isArray(current) ? current : []
  cur.forEach(function (it) { seen[it.id] = true })
  const fresh = (Array.isArray(incoming) ? incoming : []).filter(function (it) { return !seen[it.id] })
  if (!fresh.length) return { list: cur, hasMore: false }
  return { list: cur.concat(fresh).slice(-(cap || 500)), hasMore: true }
}

// ---------- 指数/自选拆分 + 周期标签（2026-12-16 从 plugin.js 下沉，两处消费面共用） ----------

// A股核心指数符号表：共享行情流的"指数"侧（面板指数卡/徽章指数区/符号表去重共用）
export const INDEX_SYMBOLS = ['SH000001', 'SZ399001', 'SZ399006', 'SH000688']
export const INDEX_SET = {}
for (let i = 0; i < INDEX_SYMBOLS.length; i++) INDEX_SET[INDEX_SYMBOLS[i]] = true

// 拆分共享行情流：指数行按流序入 idxRows；其余进 bySym（symbol→行），供按用户自选
// 顺序还原（共享流符号表是排序后的）。原 plugin.js useWatchlistData/MiniBadge 双份内联。
export function splitQuotes(list) {
  const idxRows = []
  const bySym = {}
  const rows = Array.isArray(list) ? list : []
  for (let i = 0; i < rows.length; i++) {
    const q = rows[i]
    if (INDEX_SET[q.symbol]) idxRows.push(q)
    else bySym[q.symbol] = q
  }
  return { idxRows: idxRows, bySym: bySym }
}

// ---- 行情数据时间标注（2026-12-22）----
// 徽章头部标指数（quote 自带 timestamp 毫秒时间戳）的最新时刻，代表 A 股口径；个股时刻
// 放各自行悬浮提示。同一绝对时刻按查看者本地时区显示，语义无歧义。
// 行情流内最大上游时间戳（毫秒）；无任何带 timestamp 的行（旧缓存/上游缺字段）返回 null，调用方隐藏。
export function maxQuoteTime(list) {
  if (!Array.isArray(list)) return null
  let t = null
  for (let i = 0; i < list.length; i++) {
    const q = list[i]
    if (!q || typeof q.timestamp !== 'number' || !isFinite(q.timestamp)) continue
    if (t === null || q.timestamp > t) t = q.timestamp
  }
  return t
}

// K线周期 → 中文标签（并集表含 '1m'：KlineCard 用；DetailView 周期丸不含 '1m'，
// 原本走 lb[p]||p fallback，统一后行为等价——'1m' 不在其 ps 列表中永不命中）
export const PERIOD_LABELS = { '1m': '1分', '5m': '5分', '15m': '15分', '30m': '30分', '60m': '60分', day: '日K', week: '周K', month: '月K' }

// ---- 徽章沉浸式淡出（2026-12-22，参照 dsh-stock-bar"空闲淡出/悬停恢复"）----
// 空闲阈值：指针离开（且无焦点/拖拽）持续此时长后进入淡出态；hover/焦点/拖拽任一持有即唤醒
// 测试时钟接缝（对齐 XQ_*_MS qa env 家族）：e2e 经 addInitScript 设 window.__XQ_BADGE_DIM_MS__
// 把阈值缩到 1s，省去用例内 20s+ 的贴边等待。生产环境不会设置该全局——模块加载时一次性读取。
var dimMs = 10000
try {
  if (typeof window !== 'undefined' && isFinite(Number(window.__XQ_BADGE_DIM_MS__)) && Number(window.__XQ_BADGE_DIM_MS__) > 0) {
    dimMs = Number(window.__XQ_BADGE_DIM_MS__)
  }
} catch (e) { /* 非浏览器环境（qa 直测）：默认值 */ }
export const BADGE_DIM_IDLE_MS = dimMs

// 纯决策：给定交互状态与当前时刻，返回徽章是否应处于淡出态。
// sinceLeaveAt 为"最近一次失去交互持有"的时刻；undefined/非数（从未离开过）永不淡出。
export function badgeDimmed(s, nowMs) {
  if (!s || s.hovered || s.focused || s.dragging) return false
  if (typeof s.sinceLeaveAt !== 'number' || !isFinite(s.sinceLeaveAt)) return false
  return nowMs - s.sinceLeaveAt >= BADGE_DIM_IDLE_MS
}
