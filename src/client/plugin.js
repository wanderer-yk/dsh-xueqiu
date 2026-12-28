// src/client/plugin.js — dsh-xueqiu Client 插件入口（手写真源）。
// UI 组合：嵌入式面板 + 迷你徽章 + 指数条 + Agent 工具卡片 + 槽位注册。
// 纯逻辑/传输/样式拆在 sibling 模块；React/host/styles 为加载环境注入的运行时符号
//（动态闭包注入 / 静态 require react），模块内禁止 import 它们。
// 本文件与模块一起由 scripts/gen-static.py 捆绑生成 dynamic/client.js 与
// src/client/index.js——勿手改生成物。

import { CSS_TEXT } from './css.js'
import { call } from './transport.js'
import { fmt, fmtPct, fmtBig, fmtVol, fmtTime, fmtDay, colorOf, viewport, pageHidden, aSession, sessionsText, sessionOpenFor, klcNormRows, klcPrecision, klineBeginFor, mergeNewsPage, INDEX_SYMBOLS, INDEX_SET, splitQuotes, PERIOD_LABELS, maxQuoteTime } from './pure.js'
import { makeIndexPoll } from './poll.js'
import { makeUiStore } from './ui-store.js'
import { xqParseResult } from './parse.js'
import { cssVarColor, klcPalette, klcStyles, minuteArea } from './chart-styles.js'

export default {
  // DSH 0.4.0 起 timer 服务键改为 std:timer（同 host 侧；ctx.timeout/interval 仍混入 ctx）
  inject: ['std:timer'],
  apply(ctx) {
    // 样式注入接缝（P1-A）：动态运行时用宿主 styles 服务；静态 bundle 自管 <style> 标签
    // （随插件停用移除交给卸载流程）。运行时判定取代 gen-static.py 的文本替换。
    function insertCss(css) {
      if (typeof styles !== 'undefined' && styles && typeof styles.insert === 'function') { styles.insert(css); return }
      if (typeof document === 'undefined' || !document.head) return
      const tag = document.createElement('style')
      tag.setAttribute('data-plugin', 'dsh-xueqiu')
      tag.textContent = css
      document.head.appendChild(tag)
    }
    insertCss(CSS_TEXT)

    function el(type, props, children) { return React.createElement(type, props, children) }

    // ---- 共享行情轮询层（P3：指数∪自选单请求流，服务面板/徽章/指数条三个消费面）----
    // 符号表动态求值：指数 ∪ 自选（面板打开=全部自选，关闭=前 12 只——徽章速览只需 12）。
    // 开市 20s 节拍；休市由 poll 层节流到 60s；页面隐藏暂停、回前台 5s 节流刷新、
    // in-flight 去重、卸载退订（末位退订停表）。ui 在下方定义，getSymbols 惰性求值时已就绪。
    const watchlistRef = { symbols: [], sync: null }   // 共享流与 add/remove 共读的自选表（开合面状态走 ui store）；sync = 宿主同步健康
    // P3：自选表水合 + 低频对账。watchlist.get 是本地 RPC（host 云端自动同步另有
    // 10 分钟节流）。水合失败重试（apply 早期 RPC 可能早于 /xq-rpc 就绪）；符号表
    // 变化即触发共享流拉一轮（否则要等 ≤20s 的下一 tick，徽章/面板空窗）；60s 对账
    // 兜住云端镜像与跨端变化（原徽章 30s 轮询的传播职责）。
    function syncWatchlist() {
      return call('watchlist.get', {}).then(function (d) {
        const wl = (d && d.symbols) || []
        const changed = wl.length !== watchlistRef.symbols.length || wl.some(function (s, i) { return watchlistRef.symbols[i] !== s })
        if (!changed) {
          watchlistRef.sync = (d && d.sync) || watchlistRef.sync   // 同步健康随对账更新（失败/恢复都要可见）
          return
        }
        watchlistRef.symbols = wl
        watchlistRef.sync = (d && d.sync) || watchlistRef.sync
        try { subscribeQuotes.trigger() } catch (e) { /* 流未订阅时忽略 */ }
      }).catch(function () { /* 静默：下一轮对账重试 */ })
    }
    let hydrateTries = 0
    function hydrateWatchlist() {
      syncWatchlist().then(function () {
        if (watchlistRef.symbols.length || ++hydrateTries > 10) return
        ctx.timeout(hydrateWatchlist, 2000 + hydrateTries * 1500)
      })
    }
    hydrateWatchlist()
    ctx.interval(syncWatchlist, 60000)
    const subscribeQuotes = makeIndexPoll({
      call: call,
      getSymbols: function () {
        const wl = watchlistRef.symbols
        const cap = (typeof ui !== 'undefined' && ui && ui.open) ? wl.length : Math.min(wl.length, 12)
        const out = INDEX_SYMBOLS.slice()
        const extras = []
        for (let i = 0; i < cap && i < wl.length; i++) if (!INDEX_SET[wl[i]]) extras.push(wl[i])
        // 只排自选段（缓存 key 稳定性不变）；指数前缀保持 README 宣称顺序（上证/深证/创业/科创50）
        // ——旧实现整表排序把科创50推到第2位，三个指数消费面全部错位（2026-12-16 复审）
        return out.concat(extras.sort())
      },
      chunkSize: 40,
      interval: function (fn, ms) { return ctx.interval(fn, ms) },
      hidden: pageHidden,
      now: function () { return Date.now() },
      listenVis: function (fn) { return onVisChange(fn) },
    })

    // visibilitychange 监听样板收口（共享流/详情活性/面板轮询三处共用）：try 包裹 add，
    // 返回 cleanup 函数。poll 层的 listenVis 注入点保留（依赖注入接口不变）。
    function onVisChange(fn) {
      try {
        document.addEventListener('visibilitychange', fn)
        return function () { try { document.removeEventListener('visibilitychange', fn) } catch (e) { /* ignore */ } }
      } catch (e) { return function () { /* 无 document 环境 */ } }
    }

    // A股开市 ref：接共享指数层的真实 market status（节假日感知——纯时区推算会在法定假日空转一整天）。
    // 多处订阅（详情活性/K线滚动）零额外上游请求（共享层去重）。
    function useAOpen() {
      const ref = React.useRef(false)
      React.useEffect(function () {
        return subscribeQuotes(function (list, status) { ref.current = status === 5 || status === 6 })
      }, [])
      return ref
    }

    // ---------- 共享 UI 状态：面板开合 / 当前标签 / 徽章位置 ----------
    // 实现是 pure-helpers 区的 makeUiStore 工厂（P1-B）；saveUi 先定义（工厂需要它作 persist），
    // 其闭包引用的 ui 在首次防抖触发前必然完成初始化。
    const saveUi = ctx.debounce(function () {
      call('ui.set', { tab: ui.tab, open: ui.open, badgePos: ui.badgePos, badgeW: ui.badgeW, dockH: ui.dockH }).catch(function () { /* 忽略 */ })
    }, 800)
    const ui = makeUiStore(saveUi)

    // 徽章拖拽引用（实例唯一）
    let badgeDrag = null
    let badgeMoved = false

    // 面板高度拖拽引用（实例唯一，避免组件重渲染丢失状态）
    const dockResize = { active: false, startY: 0, startH: 0, h: 0, body: null }

    // ---------- 图表引擎：KLineChart v10（canvas；UMD 由 gen-static.py 注入静态形态，动态会话无库时降级提示） ----------
    // 选型对比（2026-08，实测 gzip 体积）：KLineChart 10.0.2 59.8KB vs lightweight-charts 5.2.1 62.3KB vs ECharts ~330KB。
    // 胜出理由：零依赖、A股原生观感（红涨绿跌）、内置 MA/VOL 指标与十字光标 legend、dataLoader 反向加载直接对接右拖拉历史。
    function klcLib() {
      try { return (typeof window !== 'undefined' && window.klinecharts) || null } catch (e) { return null }
    }

    // 通用图表生命周期：init + 主题监听 + 尺寸自适应，返回清理函数
    function klcSetup(K, boxRef, kind) {
      const chart = K.init(boxRef.current, { styles: klcStyles(kind, klcPalette()) })
      if (!chart) return null
      // 卸载清理时 boxRef.current 已被 React 置 null，dispose 须用闭包捕获的节点
      const box = boxRef.current
      let ro = null
      try {
        ro = new ResizeObserver(function () { chart.resize() })
        ro.observe(boxRef.current)
      } catch (e) { /* 旧环境无 RO */ }
      let mo = null
      try {
        mo = new MutationObserver(function () { chart.setStyles(klcStyles(kind, klcPalette())) })
        mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme'] })
      } catch (e) { /* 忽略 */ }
      // GUI 跟随系统配色时 DOM 属性不变（上面的 MutationObserver 永不触发），
      // 主题翻转唯一可靠信号是 matchMedia change
      let mqOff = null
      try {
        const mq = window.matchMedia('(prefers-color-scheme: dark)')
        const onScheme = function () { try { chart.setStyles(klcStyles(kind, klcPalette())) } catch (e) { /* ignore */ } }
        if (mq.addEventListener) { mq.addEventListener('change', onScheme); mqOff = function () { mq.removeEventListener('change', onScheme) } }
        else if (mq.addListener) { mq.addListener(onScheme); mqOff = function () { mq.removeListener(onScheme) } }
      } catch (e) { /* ignore */ }
      // 拖拽光标反馈（K线/分时共用）：悬停小手、按住抓手（松手点可能在图外，需 window 级兜底复位）
      const onCurDown = function () { try { box.classList.add('xq-dragging') } catch (e) { /* 忽略 */ } }
      const onCurUp = function () { try { box.classList.remove('xq-dragging') } catch (e) { /* 忽略 */ } }
      try {
        box.addEventListener('mousedown', onCurDown)
        box.addEventListener('mouseup', onCurUp)
        box.addEventListener('mouseleave', onCurUp)
        window.addEventListener('mouseup', onCurUp)
      } catch (e) { /* 忽略 */ }
      return {
        chart: chart,
        dispose: function () {
          if (ro) ro.disconnect()
          if (mo) mo.disconnect()
          if (mqOff) mqOff()
          try {
            box.removeEventListener('mousedown', onCurDown)
            box.removeEventListener('mouseup', onCurUp)
            box.removeEventListener('mouseleave', onCurUp)
            window.removeEventListener('mouseup', onCurUp)
          } catch (e) { /* 忽略 */ }
          // 卸载清理时 boxRef.current 已被 React 置 null（与 dblclick 监听同类坑），须闭包捕获节点
          try { K.dispose(box) } catch (e) { /* 忽略 */ }
        }
      }
    }

    function klcNoLib() {
      return el('div', { className: 'xq-muted', style: { padding: '24px 0', textAlign: 'center' } },
        '图表引擎（KLineChart）未加载：静态安装形态自带，动态调试会话不含 vendored 库')
    }

    // ---------- K线蜡烛图（KLineChart：内置 MA/VOL、滚轮缩放、拖拽平移、右拖自动加载更早历史） ----------
    function KlineChart(props) {
      const rows = props.rows || []
      const onNeedEarlier = props.onNeedEarlier || null
      const boxRef = React.useRef(null)
      const [noLib, setNoLib] = React.useState(false)
      const aOpenRef = useAOpen()   // K线滚动活性的开市门（真实 status，节假日感知）
      const propsRef = React.useRef(null)
      // live=false：静态快照（工具卡片）——不订阅 bar 轮询。卡片随历史消息常驻且数量随
      // 对话线性增长，每卡 3 次/分且 begin=now 绕过 host 缓存（ttl=0），多卡长会话请求
      // 随卡片数线性放大（2026-12-15 审查 M1）；详情页图表默认 live 轮询不变
      propsRef.current = { rows: rows, onNeedEarlier: onNeedEarlier, symbol: props.symbol, period: props.period, live: props.live !== false }

      // v1.22.10 起周期切换只清 kline 数据不重建详情骨架，图表可能先以空 rows 挂载、
      // 数据后到——与 MinuteChart 的 hasData 同款门控：空数据不建图，rows 到达时重建
      const hasRows = rows.length > 0
      React.useEffect(function () {
        const K = klcLib()
        if (!K || !boxRef.current) { setNoLib(true); return undefined }
        if (!hasRows) return undefined
        const h = klcSetup(K, boxRef, 'kline')
        if (!h) { setNoLib(true); return undefined }
        const chart = h.chart
        let busy = false
        let barStop = null   // subscribeBar 轮询停止句柄（effect cleanup 直接停，不赖 chart destroy 退订链）
        // 顺序要求（实测 v10）：setPeriod → setSymbol → setDataLoader。若 setSymbol 在 setPeriod 之前，
        // 两者各触发一次 init 导致数据重复叠加；setPeriod 必须设置，否则 crosshair 不触发。
        const pm = { '5m': { type: 'minute', span: 5 }, '15m': { type: 'minute', span: 15 }, '30m': { type: 'minute', span: 30 }, '60m': { type: 'hour', span: 1 }, day: { type: 'day', span: 1 }, week: { type: 'week', span: 1 }, month: { type: 'month', span: 1 } }
        chart.setPeriod(pm[props.period] || { type: 'day', span: 1 })
        chart.setSymbol({ ticker: props.symbol || 'xq', pricePrecision: klcPrecision(rows, props.precision), volumePrecision: 2 })
        chart.setDataLoader({
          getBars: function (params) {
            const done = params.callback
            if (params.type === 'init') {
              done(klcNormRows(propsRef.current.rows), { forward: true, backward: false })
              return
            }
            // v10 语义（源码 _processDataLoad/_addData）：'backward'=锚定最后一根、concat 到尾部，即拉"更新"数据
            // （盘中右缘新K线）；'forward'=锚定第一根、前插，即拉"更早"历史（右拖触底）。A股场景无实时增量，backward 恒空。
            if (params.type !== 'forward' || busy) { done([], { forward: false, backward: false }); return }
            const fetch = propsRef.current.onNeedEarlier
            if (!fetch) { done([], { forward: false, backward: false }); return }
            busy = true
            Promise.resolve(fetch(params.timestamp)).then(function (fresh) {
              busy = false
              const add = (fresh || []).filter(function (r) { return r.timestamp < params.timestamp })
              done(add, { forward: add.length > 0, backward: false })
            }, function () { busy = false; done([], { forward: false, backward: false }) })
          },
          // 盘中最后一根 bar 滚动：init 完成后 v10 自动调 subscribeBar，callback 喂单根 bar 走
          // _addData(t,'update')——timestamp > 末根 push、=== 末根 replace。不重置视图（保持拖拽/
          // 缩放位置），MA/VOL 指标随内部重算自动更新。20s 拉最新 2 根：begin=now 走零缓存路径
          // （无 begin 的 kline 缓存 TTL 高达 5min(day)/30s(分钟)，常规请求长期命中旧缓存拿不到
          // 进行中的 bar）。以图表缓冲末根（getDataList，含右拖前插的全部历史）为准，升序逐根
          // 比对，值有变化才触发（防每 20s 无谓重绘）。开市门 + 页面隐藏暂停同详情活性。
          subscribeBar: function (p) {
            if (propsRef.current.live === false) {
              // 静态快照：一次性喂入已有最后一根即返回，不建轮询
              try { if (boxRef.current) boxRef.current.__xqTickInfo = { gate: 'static', at: Date.now() } } catch (e) { /* ignore */ }
              return
            }
            const cb = p.callback
            const boxEl = boxRef.current   // 闭包捕获节点（卸载时 React 会置 null ref）
            // 诊断钩子（浏览器 e2e/排障用）：画布内容无法从 DOM 断言，在图表容器上记录最近一次
            // 应用到图表的滚动更新（push/replace 均记）
            function noteApplied(b) { try { if (boxEl) boxEl.__xqLastBar = { ts: b.timestamp, close: b.close, volume: b.volume, at: Date.now() } } catch (e) { /* ignore */ } }
            barStop = ctx.interval(function () {
              const gate = (pageHidden() ? 'hidden' : (!sessionOpenFor(propsRef.current.symbol, aOpenRef) ? 'closed:' + propsRef.current.symbol : ''))
              try { if (boxEl) boxEl.__xqTickInfo = { gate: gate, at: Date.now() } } catch (e) { /* ignore */ }
              if (gate) return
              call('kline', { symbol: propsRef.current.symbol, period: propsRef.current.period, count: 2, begin: Date.now() }).then(function (res) {
                const fresh = klcNormRows((res && res.rows) || [])
                try { if (boxEl) boxEl.__xqTickInfo = { gate: 'fetched:' + fresh.length, at: Date.now() } } catch (e) { /* ignore */ }
                if (!fresh.length) return
                let list
                try { list = chart.getDataList() || [] } catch (e) { return }
                let last = list.length ? list[list.length - 1] : null
                fresh.forEach(function (b) {
                  if (!last || b.timestamp > last.timestamp) {
                    noteApplied(b); cb(b)   // 新 bar 到点：push（推进游标）
                    last = b
                  } else if (b.timestamp === last.timestamp &&
                    (last.open !== b.open || last.high !== b.high || last.low !== b.low || last.close !== b.close || last.volume !== b.volume)) {
                    noteApplied(b); cb(b)   // 同根 bar 值演进：replace
                  }
                })
              }).catch(function () { /* 静默：下一轮 tick 重试 */ })
            }, 20000)
          },
          unsubscribeBar: function () { if (barStop) { const s = barStop; barStop = null; try { s() } catch (e) { /* ignore */ } } }
        })
        // 均线叠加到主图蜡烛 pane（paneId 指定已有主图，不传则默认新开附图 pane）——与雪球一致
        chart.createIndicator({ name: 'MA', paneId: 'candle_pane' })
        chart.createIndicator('VOL')
        chart.setOffsetRightDistance(16)
        // 双击回最新（标签文案承诺过；kline v10 自带 dblclick 仅做空十字，需手动 scrollToRealTime）
        // 拖拽光标反馈已统一在 klcSetup（K线/分时共用）
        const box = boxRef.current
        const onDbl = function () { try { chart.scrollToRealTime() } catch (e) { /* 忽略 */ } }
        box.addEventListener('dblclick', onDbl)
        return function () {
          // 卸载清理时 boxRef.current 已被 React 置 null（切 tab 触发，曾致槽位整体崩溃），须闭包捕获节点；
          // barStop 与 unsubscribeBar 双保险（不依赖 destroy 内部是否退订）
          if (barStop) { const s = barStop; barStop = null; try { s() } catch (e) { /* ignore */ } }
          try { box.removeEventListener('dblclick', onDbl) } catch (e) { /* 忽略 */ }
          h.dispose()
        }
      }, [hasRows])

      if (noLib) return klcNoLib()
      const norm = rows.length && !rows[0].timestamp ? klcNormRows(rows) : rows
      return el('div', { className: 'xq-chart-wrap' }, [
        el('div', { key: 'c', ref: boxRef, className: 'xq-klc' }),
        el('div', { key: 'lb', className: 'xq-chart-labels' }, [
          el('span', { key: 'd' }, norm.length ? fmtDay(norm[0].timestamp) + ' ~ ' + fmtDay(norm[norm.length - 1].timestamp) : ''),
          el('span', { key: 'n' }, norm.length + ' 根 · 滚轮缩放 · 右拖加载更早 · 双击回最新')
        ])
      ])
    }

    // ---------- 分时图（面积价线 + 昨收虚线 + 均价线 + 十字光标 tooltip） ----------
    function MinuteChart(props) {
      const items = props.items || []
      const lastClose = Number(props.lastClose) || 0
      const boxRef = React.useRef(null)
      const wrapRef = React.useRef(null)
      const [noLib, setNoLib] = React.useState(false)
      const [hi, setHi] = React.useState(null)
      const baseRef = React.useRef({ lastClose: lastClose })
      baseRef.current = { lastClose: lastClose }
      // 盘中活性的命令式刷新通道：主 effect 依赖只有 [hasData, symbol]，items 引用变化不会触发
      // 重建（重建=dispose+init，整图闪烁）。liveRef 持挂载实例句柄，供下方热更新 effect 改写
      // barsRef 后调 resetData() 原地换数据；appliedSig 防重复应用（挂载时主 effect 已用同批数据建图）。
      const liveRef = React.useRef(null)
      const appliedSig = React.useRef('')
      // 分时数据是详情页渐进渲染晚到的一块（quote+kline 先上屏、minute 随后 merge）：
      // effect 依赖 [] 曾导致空 items 挂载后数据到达永不刷新（空白图）。改为「空数据不挂图表，
      // 数据到达（hasData 变 true）时重建」，彻底消除竞态窗口。
      const hasData = items.length > 0

      React.useEffect(function () {
        const K = klcLib()
        if (!K || !boxRef.current) { setNoLib(true); return undefined }
        if (!hasData) return undefined   // 数据未到：不建图表（等 hasData 变 true 重建）
        // 自定义指标：昨收虚线 + 均价线（series normal → 单独附图，避免干扰价格轴刻度）
        // 注意：registerIndicator 全局只注册一次，calc 闭包捕获的是首次挂载实例的 baseRef——
        // 切换股票后旧 calc 仍读旧实例的昨收（宁德分时曾因此挂上茅台昨收 1304，y 轴被撑爆成直线）。
        // 因此每次挂载都 overrideIndicator 换成绑定当前 baseRef 的新 calc。
        if (K.getSupportedIndicators().indexOf('xq-minute') < 0) {
          K.registerIndicator({
            name: 'xq-minute', shortName: '分时', series: 'normal',
            calc: function (dataList) {
              const base = baseRef.current.lastClose
              return dataList.map(function (d) {
                return { avg: Number(d.avg_price != null ? d.avg_price : d.close), base: base }
              })
            },
            figures: [
              { key: 'base', title: '昨收: ', type: 'line', styles: function () { return { style: 'dashed', size: 1, color: cssVarColor('--dsw-alias-label-secondary', '#8a8f98') } } },
              { key: 'avg', title: '均价: ', type: 'line', styles: function () { return { style: 'solid', size: 1, color: cssVarColor('--dsw-alias-state-warn-primary', '#f59e0b') } } }
            ]
          })
        }
        const h = klcSetup(K, boxRef, 'minute')
        if (!h) { setNoLib(true); return undefined }
        const chart = h.chart
        // 数据映射：分时 items → KLineData（current 充当 o/h/l/c；avg_price/pct 挂扩展字段供指标与 tooltip 用）
        const toBars = function (list, lclose) {
          return (list || []).map(function (it) {
            const c = Number(it.current)
            const pct = lclose ? (c - lclose) / lclose * 100 : (it.percent != null ? Number(it.percent) : null)
            return {
              timestamp: Number(it.timestamp), open: c, high: Number(it.high) || c, low: Number(it.low) || c, close: c,
              volume: Number(it.volume) || 0, avg_price: it.avg_price, pct: pct
            }
          }).filter(function (d) { return d.timestamp > 0 })
        }
        const barsRef = { v: toBars(items, lastClose) }
        // 顺序要求（实测 v10）：setPeriod → setSymbol → setDataLoader（挂载 loader 触发唯一一次 init；
        // 不 setPeriod 则 crosshair 不触发，setSymbol 先于 setPeriod 会双 init 重复叠加数据）
        chart.setPeriod({ type: 'minute', span: 1 })
        chart.setSymbol({ ticker: props.symbol || 'xq', pricePrecision: klcPrecision(barsRef.v, props.precision), volumePrecision: 2 })
        chart.setDataLoader({
          getBars: function (params) {
            if (params.type === 'init') params.callback(barsRef.v, { backward: false, forward: false })
            else params.callback([], { backward: false, forward: false })
          }
        })
        const last = items.length ? Number(items[items.length - 1].current) : 0
        const up = lastClose ? last >= lastClose : true
        // 涨跌色改面积线色（palette up 色对A股即"涨"）
        chart.setStyles({ candle: { type: 'area', area: { lineColor: up ? klcPalette().up : klcPalette().down, backgroundColor: up ? 'rgba(239,68,68,0.10)' : 'rgba(34,197,94,0.10)' } } })
        chart.createIndicator({ name: 'xq-minute', paneId: 'candle_pane' })   // 均价/昨收叠加到主图分时曲线（与雪球一致）
        // 绑定当前实例 baseRef 的 calc（防跨股票串昨收，见上方注释）
        chart.overrideIndicator({ name: 'xq-minute', calc: function (dataList) {
          const base = baseRef.current.lastClose
          return dataList.map(function (d) {
            return { avg: Number(d.avg_price != null ? d.avg_price : d.close), base: base }
          })
        } })
        // 分时固定视角：禁缩放拖拽，全部笔数铺满宽度
        chart.setZoomEnabled(false)
        chart.setScrollEnabled(false)
        chart.setOffsetRightDistance(4)
        if (items.length > 1 && boxRef.current.clientWidth) {
          chart.setBarSpace(Math.max(boxRef.current.clientWidth / (items.length + 6), 0.1))
        }
        // 挂载句柄就位 + 记录本批数据签名（热更新 effect 依此跳过挂载当次的重复应用）
        liveRef.current = { chart: chart, barsRef: barsRef, toBars: toBars, box: boxRef.current }
        appliedSig.current = items.length + ':' + (items.length ? items[items.length - 1].timestamp : 0) + ':' + lastClose
        // v10.0.2 的 onCrosshairChange 事件只带 {x,y,paneId}（文档声称的 kLineData 字段实际未填），
        // 用 convertFromPixel 反查 dataIndex，再从自有 bars 取明细
        chart.subscribeAction('onCrosshairChange', function (d) {
          if (!d || typeof d.x !== 'number') { setHi(null); return }
          let p = null
          try { const r = chart.convertFromPixel([{ x: d.x, y: d.y }]); p = r && r[0] } catch (e) { /* 忽略 */ }
          const di = p && typeof p.dataIndex === 'number' ? p.dataIndex : -1
          if (di >= 0 && di < barsRef.v.length) setHi({ r: barsRef.v[di], x: d.x })
          else setHi(null)
        })
        return function () {
          liveRef.current = null
          try { chart.unsubscribeAction('onCrosshairChange') } catch (e) { /* 忽略 */ }
          h.dispose()
        }
      }, [hasData, props.symbol])

      // 盘中热更新：新一批分时数据通过「改写 barsRef + resetData()」原地应用到已挂载图表。
      // vendored v10 无 applyNewData/updateData（实测 UMD 无此符号），但 resetData 的内部实现
      // 是 _processDataLoad("init")——用既有 loader 重新 init 加载，而 loader 闭包读的正是
      // 可变 barsRef.v，所以换数据只需改引用再 resetData（涨跌色随最新价重算，笔数铺满重设宽度）。
      // 签名（笔数+末笔时间+昨收）未变则跳过——merge 触发的重渲染不必然意味着数据前进。
      React.useEffect(function () {
        const h = liveRef.current
        if (!h || !hasData) return
        const sig = items.length + ':' + (items.length ? items[items.length - 1].timestamp : 0) + ':' + lastClose
        if (sig === appliedSig.current) return
        appliedSig.current = sig
        if (typeof h.chart.resetData !== 'function') return   // 缺失环境保持旧图不崩（仅失去盘中活性）
        h.barsRef.v = h.toBars(items, lastClose)
        h.chart.resetData()
        const last = items.length ? Number(items[items.length - 1].current) : 0
        const up = lastClose ? last >= lastClose : true
        try {
          h.chart.setStyles({ candle: { type: 'area', area: { lineColor: up ? klcPalette().up : klcPalette().down, backgroundColor: up ? 'rgba(239,68,68,0.10)' : 'rgba(34,197,94,0.10)' } } })
          if (items.length > 1 && h.box && h.box.clientWidth) h.chart.setBarSpace(Math.max(h.box.clientWidth / (items.length + 6), 0.1))
        } catch (e) { /* 样式/宽度失败不影响数据已更新 */ }
      }, [items, lastClose, hasData])

      if (noLib) return klcNoLib()
      if (!hasData) return el('div', { className: 'xq-chart-wrap', style: { display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--dsw-alias-label-secondary)', fontSize: 12 } }, '分时数据加载中…')
      // 十字光标 tooltip（沿用 .xq-tip 卡片）
      let tip = null
      if (hi && hi.r) {
        const r = hi.r
        const pct = r.pct != null ? Number(r.pct) : null
        const wrapW = (wrapRef.current && wrapRef.current.offsetWidth) || 640
        const x = typeof hi.x === 'number' ? hi.x : 0
        tip = el('div', {
          key: 'tip', className: 'xq-tip',
          style: { left: x + 'px', transform: x > wrapW * 0.55 ? 'translateX(calc(-100% - 10px))' : 'translateX(10px)' }
        }, [
          el('div', { key: 'd', className: 'xq-tip-d' }, fmtTime(r.timestamp)),
          el('div', { key: 'r1', className: 'xq-tip-r' }, [
            el('span', { key: 'p', className: colorOf(pct) }, [el('span', { key: 'k', className: 'xq-tip-k' }, '价 '), fmt(r.close)]),
            el('span', { key: 'a' }, [el('span', { key: 'k', className: 'xq-tip-k' }, '均价 '), fmt(r.avg_price)]),
            el('span', { key: 'g', className: colorOf(pct) }, [el('span', { key: 'k', className: 'xq-tip-k' }, '涨跌 '), fmtPct(pct)])
          ])
        ])
      }
      return el('div', { className: 'xq-chart-wrap', ref: wrapRef }, [
        tip,
        el('div', { key: 'c', ref: boxRef, className: 'xq-klc xq-klc-min' }),
        el('div', { key: 'lb', className: 'xq-chart-labels' }, [
          el('span', { key: 'd' }, items.length ? fmtDay(items[0].timestamp) + ' 分时' : ''),
          el('span', { key: 'n' }, items.length + ' 笔')
        ])
      ])
    }
    // ---------- 面板内容（数据 + tabs + 详情） ----------
    // ---------- 数据域 hooks：按领域拆分 XueqiuPanel 的状态与取数 ----------
    // 拆分原则：状态、取数与竞态守卫原样搬移（含注释），hook 只对外暴露值和动作；
    // XueqiuPanel 退化为组合层（hook 编排 + 搜索/排序等跨域 UI 状态 + 分发渲染）。

    // 可选登录域：登录态/登录框/Cookie 输入 + 登录/退出/同步云端三个动作。
    // onSynced：登录成功或云端同步落地后回调（宿主侧身份切换会使行情缓存失效，需重拉自选）。
    function useLogin(opts) {
      const onSynced = (opts && opts.onSynced) || function () {}
      // 可选登录态（粘贴浏览器 Cookie）：null=未知，{loggedIn}=状态
      const [login, setLoginSt] = React.useState(null)
      const [loginOpen, setLoginOpen] = React.useState(false)
      const [cookieInput, setCookieInput] = React.useState('')
      const [loginBusy, setLoginBusy] = React.useState(false)
      const [loginMsg, setLoginMsg] = React.useState(null)   // {ok, text}
      React.useEffect(function () {
        call('login.status', {}).then(function (d) { setLoginSt(d || { loggedIn: false }) }).catch(function () { setLoginSt({ loggedIn: false }) })
      }, [])
      // 打开账号面板时刷新一次状态：同步健康（login.sync）随最近一次 maybeAutoSync 变化，
      // 面板里的"云端自选同步失败"提示必须反映当下而不是挂载时的旧值
      React.useEffect(function () {
        if (!loginOpen) return
        call('login.status', {}).then(function (d) { if (d) setLoginSt(d) }).catch(function () { /* 保留旧值 */ })
      }, [loginOpen])
      // 登录三动作共用样板：置 busy → call → 成功走 okText(d)（可内联状态副作用）、失败写消息 → 收 busy
      function runLoginAction(makeCall, okText) {
        setLoginBusy(true)
        makeCall().then(function (d) {
          setLoginMsg({ ok: true, text: okText(d) })
        }).catch(function (e) {
          setLoginMsg({ ok: false, text: String((e && e.message) || e) })
        }).then(function () { setLoginBusy(false) })
      }
      function doLogin() {
        const c = cookieInput.trim()
        if (!c) { setLoginMsg({ ok: false, text: '请先粘贴 Cookie' }); return }
        setLoginMsg(null)
        runLoginAction(function () { return call('login.save', { cookie: c }) }, function (d) {
          setLoginSt({ loggedIn: true, screenName: (d && d.screenName) || '', uid: d ? d.uid : null })
          setCookieInput('')
          setLoginOpen(false)
          onSynced()
          // persistWarning：登录写盘失败（会话内有效，重启后需重新粘贴）——host 侧事件留痕，UI 显式告知
          // 已登录状态下走这里是"更新 Cookie"而非首次登录，文案区分
          return (login ? 'Cookie 已更新' : '登录成功') + ((d && d.screenName) ? '：' + d.screenName : '') + (d && d.symbols ? '，已同步云端自选 ' + d.symbols.length + ' 只' : '') + (d && d.persistWarning ? '（注意：登录状态写盘失败，重启后需重新登录）' : '')
        })
      }
      function doLogout() {
        runLoginAction(function () { return call('login.logout', {}) }, function () {
          setLoginSt({ loggedIn: false })
          return '已退出登录（本地自选股保留）'
        })
      }
      function doPull() {
        setLoginMsg(null)
        runLoginAction(function () { return call('watchlist.pull', {}) }, function (d) {
          onSynced()
          return '已同步云端自选 ' + (((d && d.symbols) || []).length) + ' 只'
        })
      }
      return {
        login: login, loginOpen: loginOpen, setLoginOpen: setLoginOpen,
        cookieInput: cookieInput, setCookieInput: setCookieInput,
        loginBusy: loginBusy, loginMsg: loginMsg, setLoginMsg: setLoginMsg,
        doLogin: doLogin, doLogout: doLogout, doPull: doPull
      }
    }

    // 行情域（P3）：全部行情数据来自共享流（指数∪自选），本 hook 只做消费与记账——
    // 无自有轮询、无慢响应覆盖竞态（共享层 in-flight 去重 + 恒最新缓存）。
    function useWatchlistData(opts) {
      const setErr = opts.setErr
      const [quotes, setQuotes] = React.useState([])
      // 云端自选同步健康（宿主 maybeAutoSync 失败不再是黑洞）：自选 tab 顶部弱提示
      const [syncWarn, setSyncWarn] = React.useState(null)
      // 价格闪烁：记录上一价与变化方向（symbol -> 1|-1），行渲染时挂一次性动画类
      const prevPrices = React.useRef({})
      const [flashDir, setFlashDir] = React.useState({})
      const [indices, setIndices] = React.useState([])
      const [marketOpen, setMarketOpen] = React.useState(true)
      // 订阅共享流：按指数/自选拆分；自选按 watchlistRef 顺序排列（上游按请求序返回，
      // 而共享流符号表是排序后的，必须还原用户自选顺序）；无效/退市代码补占位行。
      React.useEffect(function () {
        return subscribeQuotes(function (list, status) {
          const split = splitQuotes(list)
          setIndices(split.idxRows)
          setMarketOpen(status === 5 || status === 6)
          const wl = watchlistRef.symbols
          const rows = []
          const dirs = {}
          for (let i = 0; i < wl.length; i++) {
            const s = wl[i]
            const q = split.bySym[s] || { symbol: s }   // 批量行情整只丢弃无效/退市代码：补占位行（现价/涨跌 '--'，仍可删除/查详情）
            rows.push(q)
            if (q.current === null || q.current === undefined) continue
            const prev = prevPrices.current[s]
            if (prev !== undefined && q.current !== prev) dirs[s] = q.current > prev ? 1 : -1
            prevPrices.current[s] = q.current
          }
          if (Object.keys(dirs).length) {
            setFlashDir(dirs)
            // 闪烁动画 .8s 播完即清（审查 F4）：类名残留会导致同向第二次变价时
            // className 未变化、React 不写 DOM、动画不重放
            setTimeout(function () {
              setFlashDir(function (prev) {
                const n = Object.assign({}, prev)
                for (const k in dirs) delete n[k]
                return Object.keys(n).length === Object.keys(prev).length ? prev : n
              })
            }, 900)
          }
          setQuotes(rows)
          setErr('')
          // 同步健康传播：syncWatchlist（60s）更新 watchlistRef.sync，这里转成渲染状态。
          // 以 error@failAt 为键比较，避免每轮回调都产生新对象触发无谓重渲染
          // 仅登录态显示：匿名无云端同步语义（且注销/旧文件残留的 error 不该吓到匿名用户）
          const sw = (watchlistRef.sync && watchlistRef.sync.loggedIn && watchlistRef.sync.error) ? watchlistRef.sync : null
          setSyncWarn(function (prev) {
            const a = prev ? (prev.error + '@' + prev.failAt) : ''
            const b = sw ? (sw.error + '@' + sw.failAt) : ''
            return a === b ? prev : sw
          })
        })
      }, [])
      // 初始/手动刷新：同步自选表（共享流符号表随之更新）+ 立即触发一轮拉取。
      function refreshMarket() {
        return call('watchlist.get', {}).then(function (wl0) {
          const wl = (wl0 && wl0.symbols) || []
          watchlistRef.symbols = wl
          watchlistRef.sync = (wl0 && wl0.sync) || watchlistRef.sync
          setErr('')
        }).catch(function (e) { setErr(String((e && e.message) || e)) })
      }
      function triggerQuotes() {
        // 触发共享流立即拉一轮（add/remove/手动刷新后不等下一 tick；空自选时 poll 层直接跳过）
        try { subscribeQuotes.trigger() } catch (e) { /* ignore */ }
      }
      function addWatch(symbol) {
        call('watchlist.add', { symbol: symbol }).then(function (data) {
          watchlistRef.symbols = (data && data.symbols) || watchlistRef.symbols
          triggerQuotes()
        }).catch(function (e) { setErr(String((e && e.message) || e)) })
      }
      function removeWatch(symbol) {
        call('watchlist.remove', { symbol: symbol }).then(function (data) {
          // 直接更新共享流符号表并触发拉取：旧实现靠下一轮轮询 ≤20s/60s 自愈幽灵行，现在立即收敛
          watchlistRef.symbols = (data && data.symbols) || watchlistRef.symbols
          setQuotes(function (qs) { return qs.filter(function (q) { return q.symbol !== symbol }) })
          triggerQuotes()
        }).catch(function (e) { setErr(String((e && e.message) || e)) })
      }
      return {
        quotes: quotes, flashDir: flashDir, indices: indices, marketOpen: marketOpen,
        syncWarn: syncWarn,
        refreshMarket: refreshMarket, addWatch: addWatch, removeWatch: removeWatch,
        triggerQuotes: triggerQuotes   // 轮询节奏 effect 用（真源 ESM 后跨 hook 裸引用会 ReferenceError，2026-12-23 e2e 抓获）
      }
    }

    // 热榜/快讯域：热榜列表 + 市场切换（hotSeq 竞态守卫）+ 快讯时间轴与翻页。
    // newsRef 是 news 的同步镜像：翻页回调里读闭包 news 是旧值（60s 轮询在翻页
    // in-flight 期间落地会被旧值 concat 回滚），所有写点必须同时更新 ref 与 state。
    function useHotNewsData(opts) {
      const setErr = opts.setErr
      const [hot, setHot] = React.useState([])
      const [hotMarket, setHotMarket] = React.useState('cn')
      // 竞态防护：热榜响应序号（旧响应到达时序号已过期则丢弃，防慢请求覆盖新结果）。
      // 快讯翻页共用同一序号：翻页与轮询/切市场互斥，后落地者胜（"只认最后一次"）
      const hotSeq = React.useRef(0)
      // 轮询闭包读当前市场（interval 闭包不随状态更新，直接捕获 state 会拿到 stale 值）
      const hotMarketRef = React.useRef(hotMarket)
      hotMarketRef.current = hotMarket
      const [news, setNews] = React.useState([])
      const newsRef = React.useRef([])   // news 镜像：供异步回调读最新列表（闭包 state 是旧值）
      const [newsMore, setNewsMore] = React.useState(false)   // 翻页加载中
      const [newsNoMore, setNewsNoMore] = React.useState(false) // 已到最旧
      function refreshContent() {
        const my = ++hotSeq.current
        const market = hotMarketRef.current   // 读当前市场（轮询闭包防 stale）
        // 热榜/快讯独立结算（2026-12-11）：旧实现 Promise.all 一边拒绝全弃——快讯被上游
        // 拒绝匿名访问（10022 用户未登录）时热榜数据被连带清空，热榜 tab 永远空白。
        // 单边失败保留另一边与各自的旧数据；仅双边都失败才报错。
        const hotP = call('hot', { market: market, size: 10 }).catch(function () { return null })
        const newsP = call('news', { count: 20 }).catch(function () { return null })
        Promise.all([hotP, newsP]).then(function (res) {
          if (hotSeq.current !== my) return   // 期间用户切了市场/触发过手动刷新/翻页中：丢弃旧响应
          const h = res[0], n = res[1]
          if (!h && !n) { setErr('热榜与快讯加载失败（会自动重试；持续失败可在面板「登录」后解除限制）'); return }
          if (h) setHot(h.list || [])
          if (n) {
            const items = n.items || []
            newsRef.current = items
            setNews(items)
            setNewsMore(false)
            setNewsNoMore(false)
          }
          setErr('')
        })
      }
      // 市场切换：立即更新选中态并单独拉取（不等下一轮轮询）；同样受 hotSeq 守护
      function pickHotMarket(m) {
        setHotMarket(m)
        const my = ++hotSeq.current
        call('hot', { market: m, size: 10 }).then(function (data) {
          if (hotSeq.current !== my) return   // 快速连点：只认最后一次
          setHot((data && data.list) || [])
        }).catch(function (e) {
          if (hotSeq.current !== my) return
          setErr(String((e && e.message) || e))
        })
      }
      // 快讯翻页：max_id = 当前最旧一条 id，返回严格更早的记录。
      // 参与序号：翻页 in-flight 期间轮询/切市场落地时，本次翻页结果作废（数据已被
      // 重置，旧翻页续接只会回滚）；反之翻页落地也使在途轮询响应作废
      function loadMoreNews() {
        if (newsMore || newsNoMore || !newsRef.current.length) return
        const maxId = newsRef.current[newsRef.current.length - 1].id
        const my = ++hotSeq.current
        setNewsMore(true)
        call('news', { count: 20, max_id: maxId }).then(function (res) {
          if (hotSeq.current !== my) { setNewsMore(false); return }   // 期间数据已重置：本次翻页作废
          // 去重保序 + 500 条截断（mergeNewsPage 纯函数，qa/client-pure.mjs 直测）
          const merged = mergeNewsPage(newsRef.current, (res && res.items) || [])
          if (!merged.hasMore) setNewsNoMore(true)
          else {
            newsRef.current = merged.list
            setNews(merged.list)
          }
          setNewsMore(false)
        }).catch(function () {
          setNewsMore(false)
        })
      }
      return {
        hot: hot, hotMarket: hotMarket, pickHotMarket: pickHotMarket,
        news: news, newsMore: newsMore, newsNoMore: newsNoMore,
        refreshContent: refreshContent, loadMoreNews: loadMoreNews
      }
    }

    // 详情域：当前标的 + 渐进式详情骨架（报价先行，分时/财务/KOL 补齐）+ K线按周期独立拉取 + 更早历史前插。
    function useDetailData(opts) {
      const setErr = opts.setErr
      const [view, setView] = React.useState(null)
      const [detail, setDetail] = React.useState(null)
      // 分区到达状态（三态等高，2026-12-22）：minute/finance/kol 各自 load→ok|err。
      // DetailView 据此渲染同构骨架（与真数据同 class 结构、等高）或失败提示，页面不再跳高。
      const [secState, setSecState] = React.useState({})
      // K线到达早于详情骨架时的暂存（view 与 period 两个 effect 并行取数，避免丢数据）
      const klineStash = React.useRef(null)
      const [klinePeriod, setKlinePeriod] = React.useState('day')
      const [chartMode, setChartMode] = React.useState('kline')
      // 前插页数封顶：10×500=5000 根，防无上限拖拽驻留
      const earlierPages = React.useRef(0)
      // K线历史获取（纯函数，不碰 React 状态）：图表右拖触底时拉更早的 500 根，返回原始行；
      // 图表内部自行前插持有全部历史，React 缓冲始终只是初始窗口（避免双数据源互相反馈）。
      function fetchEarlierKline(earliestTs) {
        if (!view || !detail || !detail.kline) return []
        if (earlierPages.current >= 10) return []
        const cur = detail.kline.rows || []
        const raw = earliestTs || (cur.length ? cur[0].timestamp : 0)
        if (!raw) return []
        // begin 回退一个安全步长：上游实测（2026-10 判别）为 inclusive 语义——返回 timestamp ≤ begin
        // 的最近 N 根。begin=raw 也能工作（raw 本身被客户端 timestamp < 过滤），回退步长只为
        // 防上游语义漂移时 add 为空导致 forward:false 截断（步长表/钳制在 pure.klineBeginFor，
        // qa/client-pure.mjs 直测）
        const begin = klineBeginFor(klinePeriod, raw)
        return call('kline', { symbol: view, period: klinePeriod, count: 500, begin: begin }).then(function (res) {
          const rows = (res && res.rows) || []
          if (rows.length) earlierPages.current++
          return rows
        }).catch(function () { return [] /* 追加失败静默：图表仍可看已有缓冲 */ })
      }
      // 详情骨架（报价/分时/财务/KOL）：只在换标的时整体重建；
      // v1.22.10 前 klinePeriod 也在依赖里，切周期会把整个详情清空重拉 5 个接口——
      // 表现为切周期时报价/图例/周期丸闪灭 100-300ms，快速连点会丢按钮
      React.useEffect(function () {
        if (!view) { setDetail(null); setSecState({}); return }
        let alive = true
        klineStash.current = null
        setDetail(null)
        setSecState({ minute: 'load', finance: 'load', kol: 'load' })
        function fb(p) { return p.catch(function () { return null }) }
        function markSec(k, st) { if (alive) setSecState(function (s) { return Object.assign({}, s, { [k]: st }) }) }
        // 渐进渲染：报价先上屏（K线由下方周期 effect 并行供给，到达早于骨架时走 stash），分时/财务/KOL 到达后补充
        const pQuote = fb(call('quoteDetail', { symbol: view }))
        const pMinute = fb(call('minute', { symbol: view }))
        const pFinance = fb(call('finance', { symbol: view }))
        const pKol = fb(call('kol', { symbol: view, count: 6 }))
        // 分区暂存（与 klineStash 同款思路）：分区响应可能早于报价落地，而合并是
        // "detail 为 null 即放弃"的函数式更新——不暂存则先到的分区数据永久丢失
        const secStash = {}
        function stashMerge(k, v) {
          secStash[k] = v
          setDetail(function (d) { return d ? Object.assign({}, d, { [k]: v }) : d })
        }
        pQuote.then(function (res) {
          if (!alive) return
          setDetail(Object.assign({
            quote: (res && res.quote) || {},
            kline: klineStash.current || { rows: [] },
            minute: { items: [], last_close: null },
            finance: { list: [] },
            kol: []
          }, secStash))
          if (!res) setErr('详情加载失败，数据可能不完整')
          // 其余部分到达后增量合并（成败都推进分区状态：err 显示"加载失败"，不再静默塌陷）
          pMinute.then(function (m) {
            if (!alive) return
            markSec('minute', m ? 'ok' : 'err')
            if (m) stashMerge('minute', m)
          })
          pFinance.then(function (f) {
            if (!alive) return
            markSec('finance', f ? 'ok' : 'err')
            if (f) stashMerge('finance', f)
          })
          pKol.then(function (k) {
            if (!alive) return
            markSec('kol', k ? 'ok' : 'err')
            if (k) stashMerge('kol', k.list || [])
          })
        }).catch(function (e) {
          if (alive) setErr(String((e && e.message) || e))
        })
        return function () { alive = false }
      }, [view])
      // K线按周期独立拉取：切周期只清图表数据、只发 1 个请求，报价与周期丸全程保持可点
      React.useEffect(function () {
        earlierPages.current = 0   // 前插计数随换标/切周期重置（图表按 key remount，配额也须归零）
        if (!view) return
        let alive = true
        setDetail(function (d) { return d ? Object.assign({}, d, { kline: { rows: [] } }) : d })
        call('kline', { symbol: view, period: klinePeriod, count: 500 }).then(function (res) {
          if (!alive || !res) return
          klineStash.current = res
          setDetail(function (d) { return d ? Object.assign({}, d, { kline: res }) : d })
        }).catch(function () { /* 周期拉取失败：保持空图，不推翻已有详情（无K线标的/瞬时失败均走此路径） */ })
        return function () { alive = false }
      }, [view, klinePeriod])

      // A股开市状态（useAOpen/sessionOpenFor 见会话助手区）：
      // tick 内自查开市状态，跨开/收市边界自愈（effect 无需依赖市场状态重启）
      const aOpen = useAOpen()

      // 盘中活性：详情打开期间，标的所属市场开市时增量刷新——报价每轮 20s、分时每 3 轮（60s）。
      // 只 merge quote/minute（骨架其余部分不动；骨架未落地时跳过不强造）。tick 内自查开市状态，
      // 跨开/收市边界自愈（effect 无需依赖市场状态重启）；页面隐藏暂停、回前台立即补刷（5s 节流）。
      // 轮询失败静默：面板级轮询失败已会写 errBox，双路轮询同写只会重复刷屏。
      React.useEffect(function () {
        if (!view) return
        let alive = true
        let n = 0
        let last = 0
        function poll(minute) {
          last = Date.now()
          const p = minute
            ? call('minute', { symbol: view })
            : call('quoteDetail', { symbol: view })
          p.then(function (res) {
            if (!alive || !res) return
            setDetail(function (d) {
              if (!d) return d
              return minute ? Object.assign({}, d, { minute: res }) : Object.assign({}, d, { quote: (res && res.quote) || d.quote })
            })
          }).catch(function () { /* 静默：保留上一次数据 */ })
        }
        function tick() {
          if (!alive || pageHidden() || !sessionOpenFor(view, aOpen)) return
          n++
          poll(false)
          if (n % 3 === 0) poll(true)
        }
        const stop = ctx.interval(tick, 20000)
        function onVis() {
          if (!pageHidden() && Date.now() - last > 5000) tick()
        }
        const offVis = onVisChange(onVis)
        return function () {
          alive = false
          if (stop) stop()
          offVis()
        }
      }, [view])

      function openDetail(symbol) {
        setChartMode('kline')
        setKlinePeriod('day')
        setView(symbol)
      }
      function closeDetail() { setView(null) }
      return {
        view: view, detail: detail,
        secState: secState,   // 详情三态（1.29.0 曾漏出——XueqiuPanel 引用未定义标识符致面板槽位崩溃，1.29.1 修复）
        klinePeriod: klinePeriod, setKlinePeriod: setKlinePeriod,
        chartMode: chartMode, setChartMode: setChartMode,
        openDetail: openDetail, closeDetail: closeDetail,
        fetchEarlierKline: fetchEarlierKline
      }
    }

    // ---------- 面板子组件：纯展示/交互，数据与动作全部经 props 传入 ----------

    // 统计格子（DetailView 财务/行情两组共用）：pairs = [[label, value], ...]
    function statGrid(key, pairs) {
      return el('div', { key: key, className: 'xq-stats' }, pairs.map(function (s, i) {
        return el('div', { key: i, className: 'xq-stat' }, [
          el('div', { key: 'k', className: 'xq-stat-k' }, s[0]),
          el('div', { key: 'v', className: 'xq-stat-v' }, s[1])
        ])
      }))
    }

    function LoginBox(props) {
      const login = props.login
      const cookieInput = props.cookieInput
      const loginBusy = props.loginBusy
      const loginMsg = props.loginMsg
      const loggedIn = !!(login && login.loggedIn)
      return el('div', { className: 'xq-login' }, [
        el('div', { key: 'hd', className: 'xq-login-hd' }, loggedIn ? '雪球账号 · 已登录' : '登录雪球（可选）'),
        loggedIn
          ? el('div', { key: 'u', className: 'xq-login-user' }, [
              '当前账号：', el('b', { key: 'b' }, login.screenName || ('uid ' + (login.uid || '?'))),
              el('span', { key: 'c', className: 'xq-acc-mark' }, ' · 云端自选股已启用，加/删自选双端同步（云端为准）')
            ])
          : el('div', { key: 'tip', className: 'xq-login-tip' }, [
              '不登录也能用（匿名模式，自选股存本地）。登录后可直接使用', el('b', { key: 'b' }, '你在雪球的云端自选股'),
              el('ol', { key: 'ol' }, [
                el('li', { key: '1' }, ['浏览器打开 ', el('a', { key: 'a', href: 'https://xueqiu.com', target: '_blank', rel: 'noreferrer' }, 'xueqiu.com'), ' 并登录']),
                el('li', { key: '2' }, 'F12 开发者工具 → Network → 刷新页面，任选一个 xueqiu.com 请求'),
                el('li', { key: '3' }, 'Request Headers 里找到 Cookie: 一行，整行复制粘贴到下面'),
                el('li', { key: '4' }, 'Cookie 仅保存在本机插件目录，不上传任何第三方')
              ])
            ]),
        login && login.expired
          ? el('div', { key: 'ex', className: 'xq-login-msg xq-login-bad' }, '登录 Cookie 已失效（云端校验被拒），请按上面步骤重新获取')
          : null,
        login && login.sync && login.sync.error
          ? el('div', { key: 'sync', className: 'xq-login-msg xq-login-bad' }, '云端自选同步失败：' + login.sync.error + '（自选显示的是本地缓存；请重新粘贴 Cookie 恢复同步）')
          : null,
        el('textarea', {
          key: 'ta',
          placeholder: '粘贴 Cookie 整行，例如 xq_a_token=...; xq_id_token=...; u=...; device_id=...',
          value: cookieInput,
          onChange: function (e) { props.onCookie(e.target.value) }
        }),
        loginMsg ? el('div', { key: 'msg', className: 'xq-login-msg ' + (loginMsg.ok ? 'xq-login-ok' : 'xq-login-bad') }, loginMsg.text) : null,
        el('div', { key: 'row', className: 'xq-login-row' }, [
          loggedIn
            ? [
                // 已登录也允许直接更新 Cookie（login.save 支持身份切换：校验→切换→清缓存→强制同步）——
                // 同步失败场景不必"先退出再登录"绕一圈（2026-12-23 用户追问补齐）
                el('button', {
                  key: 'upd', className: 'xq-btn xq-acc-on', disabled: loginBusy || !(cookieInput && cookieInput.indexOf('xq_a_token') !== -1),
                  onClick: props.onLogin
                }, loginBusy ? '校验中…' : '更新 Cookie'),
                el('button', { key: 'pull', className: 'xq-btn', disabled: loginBusy, onClick: props.onPull }, '同步云端自选'),
              ]
            : el('button', { key: 'ok', className: 'xq-btn xq-acc-on', disabled: loginBusy, onClick: props.onLogin }, loginBusy ? '校验中…' : '登录'),
          loggedIn
            ? el('button', { key: 'out', className: 'xq-btn', disabled: loginBusy, onClick: props.onLogout }, '退出登录')
            : null,
          el('button', { key: 'close', className: 'xq-btn-mini', disabled: loginBusy, onClick: props.onClose }, '关闭')
        ])
      ])
    }

    function MarketTab(props) {
      const indices = props.indices
      const quotes = props.quotes
      const flashDir = props.flashDir
      const sortK = props.sortK
      const sortAsc = props.sortAsc
      const manualCode = props.manualCode
      const sorted = quotes.slice()
      if (sortK !== 'default') {
        sorted.sort(function (a, b) {
          const av = Number(a[sortK]), bv = Number(b[sortK])
          const an = isFinite(av) ? av : -Infinity
          const bn = isFinite(bv) ? bv : -Infinity
          return sortAsc ? an - bn : bn - an
        })
      }
      function arrow(k) { return sortK === k ? (sortAsc ? ' ▲' : ' ▼') : '' }
      // 排序表头工厂：a11y 键盘/焦点属性与点击同语义（Enter/空格触发），两列共用
      function sortHead(key, k, label) {
        return el('span', {
          key: key, className: 'xq-sort-h' + (sortK === k ? ' xq-sort-on' : ''), role: 'button', tabIndex: 0,
          onClick: function () { props.onSort(k) },
          onKeyDown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); props.onSort(k) } }
        }, label + arrow(k))
      }
      const idxKids = indices.map(function (q) {
        return el('div', {
          key: q.symbol, className: 'xq-idx-card', title: '查看 ' + (q.name || q.symbol) + ' 详情',
          onClick: function () { props.onOpenDetail(q.symbol) }
        }, [
          el('div', { key: 'n', className: 'xq-idx-name' }, q.name),
          el('div', { key: 'r', className: 'xq-idx-row' }, [
            el('span', { key: 'c', className: 'xq-idx-cur ' + colorOf(q.percent) }, fmt(q.current)),
            el('span', { key: 'p', className: 'xq-idx-pct xq-pct-chip ' + colorOf(q.percent) }, fmtPct(q.percent))
          ])
        ])
      })
      const rows = sorted.map(function (q) {
        return el('div', { key: q.symbol, className: 'xq-grid-row', onClick: function () { props.onOpenDetail(q.symbol) } }, [
          el('div', { key: 'n' }, [
            el('div', { key: 'a', className: 'xq-name' }, q.name || q.symbol),
            el('div', { key: 'b', className: 'xq-sub' }, q.symbol)
          ]),
          el('div', { key: 'c', className: colorOf(q.percent) + (flashDir[q.symbol] === 1 ? ' xq-flash-up' : flashDir[q.symbol] === -1 ? ' xq-flash-down' : '') }, fmt(q.current)),
          el('div', { key: 'p' }, el('span', { key: 'pp', className: 'xq-pct-chip ' + colorOf(q.percent) }, fmtPct(q.percent))),
          el('div', { key: 'v', className: 'xq-sub' }, fmtVol(q.volume, q.symbol)),
          el('div', { key: 'a2', className: 'xq-actions' }, [
            el('button', { key: 'd', className: 'xq-btn-mini', onClick: function (e) { e.stopPropagation(); props.onOpenDetail(q.symbol) } }, '详情'),
            el('button', { key: 'r', className: 'xq-btn-mini', title: '移除自选', onClick: function (e) { e.stopPropagation(); props.onRemoveWatch(q.symbol) } }, '×')
          ])
        ])
      })
      return el('div', null, [
        el('div', { key: 'idx', className: 'xq-idx' }, idxKids),
        el('div', { key: 'wl', className: 'xq-grid' }, [
          el('div', { key: 'h', className: 'xq-grid-hd' }, [
            el('span', { key: 'c0' }, '名称'),
            sortHead('c1', 'current', '现价'),
            sortHead('c2', 'percent', '涨跌幅'),
            el('span', { key: 'c3' }, '成交量'),
            el('span', { key: 'c4' }, '操作')
          ]),
          rows.length ? rows : el('div', { key: 'empty', className: 'xq-grid-row' }, el('span', { key: 'e', className: 'xq-muted' }, '自选股为空，去「搜索」或下方添加'))
        ]),
        el('div', { key: 'add', className: 'xq-search-row' }, [
          el('input', {
            key: 'i', className: 'xq-input', placeholder: '添加代码，如 SH600519 / 00700 / AAPL',
            value: manualCode,
            onChange: function (e) { props.onManualCode(e.target.value) },
            onKeyDown: function (e) { if (e.key === 'Enter') props.onAddManual() }
          }),
          el('button', { key: 'b', className: 'xq-btn', onClick: props.onAddManual }, '添加')
        ])
      ])
    }

    function DetailView(props) {
      const view = props.view
      const detail = props.detail
      const sec = props.sec || {}
      // 骨架格：与 statGrid 同 class 结构（.xq-stats/.xq-stat），并按真格内部布局
      // （标签 10px 行 + 3px 间距 + 数值 13px 行）放两根条模拟两行文字——占位与真数据等高
      function statSkGrid(key, n) {
        return el('div', { key: key, className: 'xq-stats' }, Array.apply(null, Array(n)).map(function (_, i) {
          return el('div', { key: i, className: 'xq-stat' }, [
            el('span', { key: 'k', className: 'xq-skb', style: { display: 'block', height: '9px', width: (55 + (i * 13) % 30) + '%', marginBottom: '3px' } }),
            el('span', { key: 'v', className: 'xq-skb', style: { display: 'block', height: '14px', width: (75 + (i * 19) % 25) + '%' } })
          ])
        }))
      }
      const klinePeriod = props.klinePeriod
      const chartMode = props.chartMode
      if (!detail) return el('div', { className: 'xq-loading' }, '加载中…')
      const q = detail.quote || {}
      const kl = detail.kline || { rows: [] }
      const mn = detail.minute || { items: [], last_close: null }
      const fin = detail.finance || { list: [] }
      const kol = detail.kol || []
      const firstFin = fin.list && fin.list.length ? fin.list[0] : null
      const stats = [
        ['今开', fmt(q.open)], ['昨收', fmt(q.last_close)], ['最高', fmt(q.high)], ['最低', fmt(q.low)],
        ['成交量', fmtVol(q.volume, q.symbol)], ['成交额', fmtBig(q.amount)], ['换手率', fmt(q.turnover_rate) + '%'], ['振幅', fmt(q.amplitude) + '%'],
        ['总市值', fmtBig(q.market_capital)], ['流通市值', fmtBig(q.float_market_capital)], ['量比', fmt(q.volume_ratio)], ['PE(TTM)', fmt(q.pe_ttm)],
        ['PB', fmt(q.pb)], ['股息率', fmt(q.dividend_yield) + '%'], ['52周高', fmt(q.high52w)], ['52周低', fmt(q.low52w)]
      ]
      const finStats = firstFin ? [
        ['ROE', fmt(firstFin.avg_roe) + '%'], ['EPS', fmt(firstFin.basic_eps)],
        ['毛利率', fmt(firstFin.gross_selling_rate) + '%'], ['净利率', fmt(firstFin.net_selling_rate) + '%'],
        ['营收同比', fmt(firstFin.operating_income_yoy) + '%'], ['净利同比', fmt(firstFin.net_profit_atsopc_yoy) + '%'],
        ['资产负债率', fmt(firstFin.asset_liab_ratio) + '%'], ['每股现金流', fmt(firstFin.operate_cash_flow_ps)]
      ] : []
      const kolKids = kol.map(function (u) {
        return el('span', { key: u.id, className: 'xq-kol-chip' }, [
          u.screen_name || ('用户' + u.id),
          u.verified ? el('span', { key: 'v', className: 'xq-verif' }, '✓') : null,
          ' · ' + fmtBig(u.followers_count) + '粉'
        ])
      })
      // 行情主标题：现价 + 涨跌额 + 涨跌幅（参考雪球 ¥18.23 +0.14 +0.77% 层级）
      // 精度取现价自身小数位（港交所 1 位等），涨跌额同精度
      const qDigits = (function () {
        const m = String(q.current == null ? '' : q.current).split('.')
        const d = m[1] ? m[1].length : 0
        return Math.max(2, Math.min(4, d))
      })()
      const chgRaw = (q.current != null && q.last_close != null) ? (Number(q.current) - Number(q.last_close)) : null
      const chgStr = (chgRaw != null && isFinite(chgRaw)) ? (chgRaw > 0 ? '+' + fmt(chgRaw, qDigits) : (chgRaw < 0 ? '-' + fmt(Math.abs(chgRaw), qDigits) : fmt(0, qDigits))) : ''
      const priceCls = colorOf(q.percent)
      return el('div', null, [
        el('div', { key: 'h', className: 'xq-detail-head' }, [
          el('button', { key: 'b', className: 'xq-btn-mini', onClick: props.onBack }, '← 返回'),
          el('span', { key: 'n', className: 'xq-detail-name' }, q.name || view),
          el('span', { key: 'c', className: 'xq-detail-code' }, view),
          el('span', { key: 'sp', className: 'xq-spacer' }),
          el('div', { key: 'px', className: 'xq-detail-price' }, [
            el('span', { key: 'cur', className: 'xq-detail-cur ' + priceCls }, fmt(q.current, qDigits)),
            el('span', { key: 'dl', className: 'xq-detail-delta' }, [
              chgStr ? el('span', { key: 'chg', className: 'xq-detail-chg ' + priceCls }, chgStr) : null,
              el('span', { key: 'pct', className: 'xq-detail-pct ' + priceCls }, fmtPct(q.percent))
            ])
          ])
        ]),
        statGrid('st', stats),
        el('div', { key: 'kl', className: 'xq-card' }, [
          el('div', { key: 't', className: 'xq-card-t' }, [
            el('span', { key: 't' }, '走势'),
            el('span', { key: 'modes', className: 'xq-modes' }, [
              el('button', { key: 'k', className: chartMode === 'kline' ? 'xq-on' : '', onClick: function () { props.onChartMode('kline') } }, 'K线'),
              el('button', { key: 'm', className: chartMode === 'minute' ? 'xq-on' : '', onClick: function () { props.onChartMode('minute') } }, '分时')
            ]),
            el('span', { key: 'sp', className: 'xq-spacer' }),
            chartMode === 'kline' ? el('span', { key: 'pd', className: 'xq-periods' }, (function () {
              const ps = ['5m', '15m', '30m', '60m', 'day', 'week', 'month']
              return ps.map(function (p) {
                return el('button', {
                  key: p, className: klinePeriod === p ? 'xq-on' : '',
                  onClick: function () { props.onKlinePeriod(p) }
                }, PERIOD_LABELS[p] || p)
              })
            })()) : null
          ]),
          chartMode === 'kline'
            ? el(KlineChart, { key: 'k' + view + klinePeriod, symbol: view, period: klinePeriod, rows: kl.rows, onNeedEarlier: props.onNeedEarlier })
            : el(MinuteChart, { key: 'm' + view, symbol: view, items: mn.items, lastClose: mn.last_close })
        ]),
        firstFin ? el('div', { key: 'fin', className: 'xq-card', 'data-testid': 'xq-fin-card' }, [
          el('div', { key: 't', className: 'xq-card-t' }, '财务指标 · ' + (firstFin.report_name || '')),
          statGrid('g', finStats)
        ]) : sec.finance === 'load' ? el('div', { key: 'fin', className: 'xq-card', 'data-testid': 'xq-fin-card' }, [
          el('div', { key: 't', className: 'xq-card-t' }, '财务指标'),
          statSkGrid('gs', 8)
        ]) : sec.finance === 'err' ? el('div', { key: 'fin', className: 'xq-card', 'data-testid': 'xq-fin-card' }, [
          el('div', { key: 't', className: 'xq-card-t' }, '财务指标'),
          el('div', { key: 'f', className: 'xq-sec-err' }, '加载失败（数据可能不完整）')
        ]) : null,
        kolKids.length ? el('div', { key: 'kol', className: 'xq-card', 'data-testid': 'xq-kol-card' }, [
          el('div', { key: 't', className: 'xq-card-t' }, '热议用户'),
          el('div', { key: 'l', className: 'xq-kol' }, kolKids)
        ]) : sec.kol === 'load' ? el('div', { key: 'kol', className: 'xq-card', 'data-testid': 'xq-kol-card' }, [
          el('div', { key: 't', className: 'xq-card-t' }, '热议用户'),
          el('div', { key: 'l', className: 'xq-kol' }, [
            el('span', { key: 'k0', className: 'xq-kol-chip' }, el('span', { className: 'xq-skb', style: { display: 'inline-block', width: '72px' } })),
            el('span', { key: 'k1', className: 'xq-kol-chip' }, el('span', { className: 'xq-skb', style: { display: 'inline-block', width: '64px' } })),
            el('span', { key: 'k2', className: 'xq-kol-chip' }, el('span', { className: 'xq-skb', style: { display: 'inline-block', width: '80px' } })),
            el('span', { key: 'k3', className: 'xq-kol-chip' }, el('span', { className: 'xq-skb', style: { display: 'inline-block', width: '56px' } }))
          ])
        ]) : sec.kol === 'err' ? el('div', { key: 'kol', className: 'xq-card', 'data-testid': 'xq-kol-card' }, [
          el('div', { key: 't', className: 'xq-card-t' }, '热议用户'),
          el('div', { key: 'l', className: 'xq-sec-err' }, '加载失败（数据可能不完整）')
        ]) : null
      ])
    }

    function HotTab(props) {
      const hot = props.hot
      const hotMarket = props.hotMarket
      const markets = [['cn', 'A股'], ['us', '美股'], ['hk', '港股'], ['global', '全球']]
      return el('div', null, [
        el('div', { key: 'seg', className: 'xq-seg', style: { marginBottom: 8 } }, markets.map(function (m) {
          return el('button', {
            key: m[0], className: hotMarket === m[0] ? 'xq-seg-on' : '',
            onClick: function () { props.onPickMarket(m[0]) }
          }, m[1])
        })),
        el('div', { key: 'list', className: 'xq-grid' }, hot.map(function (it, i) {
          return el('div', { key: it.symbol, className: 'xq-hot-row', 'data-testid': 'xq-hot-row', onClick: function () { props.onOpenDetail(it.symbol) } }, [
            el('span', { key: 'r', className: 'xq-rank' }, String(i + 1)),
            el('div', { key: 'n' }, [
              el('div', { key: 'a', className: 'xq-name' }, it.name),
              el('div', { key: 'b', className: 'xq-sub' }, it.symbol)
            ]),
            el('span', { key: 'sp', className: 'xq-spacer' }),
            el('span', { key: 'c', className: colorOf(it.percent) }, fmt(it.current)),
            el('span', { key: 'p', className: colorOf(it.percent) }, fmtPct(it.percent)),
            el('button', { key: 'd', className: 'xq-btn-mini', onClick: function (e) { e.stopPropagation(); props.onOpenDetail(it.symbol) } }, '详情')
          ])
        }))
      ])
    }

    function SearchTab(props) {
      const searchQ = props.searchQ
      const searchMode = props.searchMode
      const searchRes = props.searchRes
      const searching = props.searching
      const isPost = searchMode === 'post'
      const resKids = searchRes.map(function (r) {
        const title = isPost ? (r.title || '') : r.name
        const sub = isPost ? ((r.user ? r.user.screen_name + ' · ' : '') + fmtBig(r.view_count) + '阅读') : (r.code || '')
        const desc = isPost ? String(r.text || '').slice(0, 60) : sub
        return el('div', { key: String(r.id || r.code), className: 'xq-grid-row' }, [
          el('div', { key: 'n' }, [
            el('div', { key: 'a', className: 'xq-name' }, title || '（无标题）'),
            el('div', { key: 'b', className: 'xq-sub' }, desc)
          ]),
          el('div', { key: 'c', className: 'xq-sub' }, sub),
          el('div', { key: 'p', className: 'xq-sub' }, isPost ? fmtDay(r.created_at) : ''),
          el('div', { key: 'a2', className: 'xq-actions' }, isPost
            ? null
            : [
              el('button', { key: 'd', className: 'xq-btn-mini', onClick: function () { props.onOpenDetail(r.code) } }, '详情'),
              el('button', { key: 'w', className: 'xq-btn-mini', onClick: function () { props.onAddWatch(r.code) } }, '加自选')
            ])
        ])
      })
      return el('div', null, [
        el('div', { key: 'row', className: 'xq-search-row' }, [
          el('input', {
            key: 'i', className: 'xq-input', placeholder: searchMode === 'stock' ? '搜索股票，如「茅台」' : '搜索帖子，如「段永平」',
            value: searchQ,
            onChange: function (e) { props.onQ(e.target.value) },
            onKeyDown: function (e) { if (e.key === 'Enter') props.onSearch() }
          }),
          el('button', { key: 'b', className: 'xq-btn', disabled: searching, onClick: props.onSearch }, searching ? '搜索中…' : '搜索')
        ]),
        el('div', { key: 'seg', className: 'xq-seg', style: { marginBottom: 8 } }, [
          el('button', { key: 's', className: searchMode === 'stock' ? 'xq-seg-on' : '', onClick: function () { props.onMode('stock') } }, '股票'),
          el('button', { key: 'p', className: searchMode === 'post' ? 'xq-seg-on' : '', onClick: function () { props.onMode('post') } }, '帖子')
        ]),
        searchRes.length ? el('div', { key: 'res', className: 'xq-grid' }, [
          el('div', { key: 'h', className: 'xq-grid-hd' }, ['结果', '', '', ''].map(function (t, i) { return el('span', { key: i }, t) })),
          resKids
        ]) : el('div', { key: 'tip', className: 'xq-muted' }, '输入关键词搜索，回车或点搜索')
      ])
    }

    function NewsTab(props) {
      const news = props.news
      const newsMore = props.newsMore
      const newsNoMore = props.newsNoMore
      // 时间轴：按「今天/昨天/M月D日」分组，每组一个锚点头
      const kids = []
      let lastDay = null
      news.forEach(function (it) {
        const d = new Date(it.created_at)
        const now = new Date()
        if (isNaN(d.getTime())) {   // 脏/缺失时间：跳过分组头（否则渲染 "NaN月NaN日"）
          kids.push(el('div', { key: String(it.id), className: 'xq-news-item' + (it.mark === 1 ? ' xq-important' : '') }, [
            el('div', { key: 't' }, it.text),
            el('div', { key: 'm', className: 'xq-news-time' }, fmtTime(it.created_at) + (it.mark === 1 ? ' · 重要' : ''))
          ]))
          return
        }
        const sameDay = function (a, b) { return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate() }
        const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
        let label = null
        const dayKey = d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate()
        if (dayKey !== lastDay) {
          lastDay = dayKey
          label = sameDay(d, now) ? '今天' : (sameDay(d, yest) ? '昨天' : (d.getMonth() + 1) + '月' + d.getDate() + '日')
        }
        if (label) kids.push(el('div', { key: 'g' + dayKey, className: 'xq-news-group' }, label))
        kids.push(el('div', { key: String(it.id), className: 'xq-news-item' + (it.mark === 1 ? ' xq-important' : '') }, [
          el('div', { key: 't' }, it.text),
          el('div', { key: 'm', className: 'xq-news-time' }, fmtTime(it.created_at) + (it.mark === 1 ? ' · 重要' : ''))
        ]))
      })
      // 滚动到底自动加载；手动入口兜底（滚轮惯性/触控板场景）
      kids.push(el('div', {
        key: 'more',
        className: 'xq-news-more',
        onClick: function () { props.onLoadMore() }
      }, newsMore ? '加载中…' : (newsNoMore ? '没有更早的快讯了' : '加载更早 ↑')))
      return news.length
        ? el('div', {
            className: 'xq-news xq-news-tl',
            onScroll: function (e) {
              const n = e.target
              if (n.scrollTop + n.clientHeight >= n.scrollHeight - 40) props.onLoadMore()
            }
          }, kids)
        : el('div', { className: 'xq-muted' }, '暂无快讯')
    }

    // ---------- 主面板：hook 编排 + 跨域 UI 状态（排序/搜索/tab）+ 分发渲染 ----------
    function XueqiuPanel() {
      const [err, setErr] = React.useState('')
      const [loading, setLoading] = React.useState(true)
      const [sortK, setSortK] = React.useState('default')
      const [sortAsc, setSortAsc] = React.useState(false)
      const [searchQ, setSearchQ] = React.useState('')
      const [searchMode, setSearchMode] = React.useState('stock')
      const [searchRes, setSearchRes] = React.useState([])
      const [searching, setSearching] = React.useState(false)
      const [manualCode, setManualCode] = React.useState('')
      // 竞态防护：搜索的响应序号（快速连搜只认最后一次）
      const searchSeq = React.useRef(0)
      const tab = ui.tab
      function setTab(t) { ui.set({ tab: t }) }

      // ---- 数据域 hooks（顺序即 effect 执行顺序，不可条件调用）----
      const { quotes, flashDir, indices, marketOpen, syncWarn, refreshMarket, addWatch, removeWatch, triggerQuotes } = useWatchlistData({ setErr: setErr })
      const { login, loginOpen, setLoginOpen, cookieInput, setCookieInput, loginBusy, loginMsg, setLoginMsg, doLogin, doLogout, doPull } = useLogin({ onSynced: refreshMarket })
      const { hot, hotMarket, pickHotMarket, news, newsMore, newsNoMore, refreshContent, loadMoreNews } = useHotNewsData({ setErr: setErr })
      const { view, detail, secState, klinePeriod, setKlinePeriod, chartMode, setChartMode, openDetail, closeDetail, fetchEarlierKline } = useDetailData({ setErr: setErr })

      // 初始加载：行情 → 内容（热榜/快讯）；登录态在 useLogin 内并行探测
      React.useEffect(function () {
        setLoading(true)
        refreshMarket().then(function () { return refreshContent() })
          .then(function () { setLoading(false) })
          .catch(function () { setLoading(false) })
        return function () { /* 一次性 */ }
      }, [])

      // 轮询节奏随开闭市切换；页面隐藏暂停（省请求、降低风控概率），回前台立即刷新一次
      React.useEffect(function () {
        const marketMs = marketOpen ? 20000 : 60000
        const contentMs = marketOpen ? 60000 : 180000
        // 只触发行情流，不再整表 watchlist.get：60s syncWatchlist 对账已覆盖符号表传播
        // （审查 F3——旧实现面板打开时 watchlist.get 达 3-6 次/分，纯冗余）
        const stopA = ctx.interval(function () { if (!pageHidden()) triggerQuotes() }, marketMs)
        const stopB = ctx.interval(function () { if (!pageHidden()) refreshContent() }, contentMs)
        const offVis = onVisChange(function () {
          if (!pageHidden()) { refreshMarket(); refreshContent() }
        })
        return function () {
          if (stopA) stopA(); if (stopB) stopB()
          offVis()
        }
      }, [marketOpen])

      // Esc：先关详情，再收起面板（输入框内不触发）
      React.useEffect(function () {
        if (typeof window === 'undefined' || !window.addEventListener) return function () {}
        function onKey(e) {
          if (e.key !== 'Escape') return
          const t = e.target
          if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
          if (loginOpen) setLoginOpen(false)
          else if (view) closeDetail()
          else ui.set({ open: false })
        }
        window.addEventListener('keydown', onKey)
        return function () { window.removeEventListener('keydown', onKey) }
      }, [view, loginOpen])

      function sortBy(k) {
        if (sortK === k) setSortAsc(!sortAsc)
        else { setSortK(k); setSortAsc(false) }
      }

      function switchSearchMode(m) {
        setSearchMode(m)
        setSearchRes([])
      }

      function doSearch() {
        const q = searchQ.trim()
        if (!q) return
        setSearching(true)
        const my = ++searchSeq.current
        const p = searchMode === 'stock'
          ? call('search', { q: q, count: 8 })
          : call('searchPosts', { q: q, count: 10 })
        p.then(function (data) {
          if (searchSeq.current !== my) return   // 快速连搜：只认最后一次
          setSearchRes((data && data.list) || [])
        }).catch(function (e) {
          if (searchSeq.current !== my) return
          setErr(String((e && e.message) || e))
          setSearchRes([])
        }).then(function () { if (searchSeq.current === my) setSearching(false) })
      }

      function addManual() {
        const code = manualCode.trim().toUpperCase()
        if (!code) return
        addWatch(code)
        setManualCode('')
      }

      const tabs = el('div', { className: 'xq-tabs' }, [
        ['market', '行情'], ['hot', '热榜'], ['search', '搜索'], ['news', '快讯']
      ].map(function (t) {
        return el('button', {
          key: t[0], className: 'xq-tab' + (tab === t[0] ? ' xq-tab-active' : ''), 'data-testid': 'xq-tab',
          onClick: function () { setTab(t[0]); if (view) closeDetail() }
        }, t[1])
      }).concat([
        el('span', { key: 'sp', className: 'xq-spacer' }),
        el('button', {
          key: 'acc', className: 'xq-btn xq-acc-btn' + (login && login.loggedIn ? ' xq-acc-on' : ''),
          title: login && login.loggedIn
            ? (login.sync && login.sync.error ? '⚠ 已登录但云端自选同步失败：' + login.sync.error + '（点击管理）' : '已登录：' + (login.screenName || login.uid || '') + '（点击管理）')
            : '可选：登录雪球后使用云端自选股',
          onClick: function () { setLoginMsg(null); setLoginOpen(true) }
        }, login && login.loggedIn ? (login.sync && login.sync.error ? '👤⚠ ' + (login.screenName || '已登录') : '👤 ' + (login.screenName || '已登录')) : '👤 登录'),
        el('button', {
          key: 'btn', className: 'xq-btn', disabled: loading, title: '刷新全部数据',
          onClick: function () {
            setLoading(true)
            Promise.all([refreshMarket(), refreshContent()]).then(function () { setLoading(false) }).catch(function () { setLoading(false) })
          }
        }, loading ? [el('span', { key: 's', className: 'xq-refresh-spin' }, '⟳'), ' 刷新中'] : '刷新')
      ]))

      const errBox = err ? el('div', { className: 'xq-err', role: 'alert' }, err) : null
      // 云端自选同步失败提示（宿主记录、60s 对账传播）：自选仍按本地缓存展示，
      // 但用户必须能看出"数据不再跟随云端"，而不是无声停更。
      // 2026-12-25 用户实证"token 失效两周无感知"：弱提示只在自选 tab 显示，而行情走
      // 匿名 cookie 照常刷新，用户没有任何理由点进自选 tab——升级为全 tab 横幅（role=alert），
      // cookie 失效类错误直接给出"重新粘贴 Cookie"的出路文案而不是裸错误码。
      const syncCookieInvalid = syncWarn && /cookie_expired|login_required|用户id无效|请先登录|未登录|登录已失效|token\s*(无效|错误|过期|失效)|cookie\s*(无效|过期|失效)/i.test(syncWarn.error) // 判定真源在 src/host/classify.js，枚举改动须两侧同步
      // 注意：syncWarn 为 null 时绝不能在后续表达式里裸引用 syncWarn.error——三元只求值
      // 命中分支，但 null 时命中的恰是 else 分支（2026-12-25 e2e 实证：null 解引用直接
      // 把 dock 槽位打崩，面板整体不渲染）。先档 null 再进三元。
      const syncWarnText = !syncWarn ? '' : (syncCookieInvalid
        ? '登录 Cookie 已失效（云端自选同步失败：' + syncWarn.error + '）——自选显示的是本地缓存，行情为匿名数据。'
        : '云端自选同步失败（' + syncWarn.error + '）——自选显示的是本地缓存。')
      const syncWarnBox = (syncWarn && !loginOpen)
        ? el('div', { className: 'xq-err', role: 'alert' }, [
            syncWarnText,
            // 「重新粘贴 Cookie」只对 cookie 失效类失败显示：network/timeout 等瞬时故障贴这个按钮会误导
            //（2026-12-25 review (b)2）
            syncCookieInvalid && el('button', {
              key: 'relogin', className: 'xq-btn-mini', style: { marginLeft: '6px', cursor: 'pointer' },
              onClick: function () { setLoginOpen(true) }
            }, '重新粘贴 Cookie')
          ])
        : null

      let content
      if (loginOpen) {
        content = el(LoginBox, {
          login: login, cookieInput: cookieInput, onCookie: setCookieInput,
          loginBusy: loginBusy, loginMsg: loginMsg,
          onLogin: doLogin, onLogout: doLogout, onPull: doPull,
          onClose: function () { setLoginOpen(false); setLoginMsg(null) }
        })
      } else if (view) {
        content = el(DetailView, {
          view: view, detail: detail, sec: secState,
          klinePeriod: klinePeriod, chartMode: chartMode,
          onBack: closeDetail, onChartMode: setChartMode, onKlinePeriod: setKlinePeriod,
          onNeedEarlier: fetchEarlierKline
        })
      } else if (tab === 'market') {
        content = el(MarketTab, {
          indices: indices, quotes: quotes, flashDir: flashDir,
          sortK: sortK, sortAsc: sortAsc, onSort: sortBy,
          manualCode: manualCode, onManualCode: setManualCode, onAddManual: addManual,
          onOpenDetail: openDetail, onRemoveWatch: removeWatch
        })
      } else if (tab === 'hot') {
        content = el(HotTab, { hot: hot, hotMarket: hotMarket, onPickMarket: pickHotMarket, onOpenDetail: openDetail })
      } else if (tab === 'search') {
        content = el(SearchTab, {
          searchQ: searchQ, onQ: setSearchQ,
          searchMode: searchMode, onMode: switchSearchMode,
          searchRes: searchRes, searching: searching, onSearch: doSearch,
          onOpenDetail: openDetail, onAddWatch: addWatch
        })
      } else {
        content = el(NewsTab, { news: news, newsMore: newsMore, newsNoMore: newsNoMore, onLoadMore: loadMoreNews })
      }

      // key 变化触发 xq-fade-in 重放：tab/详情切换有轻微淡入
      return el('div', null, [tabs, errBox, syncWarnBox, el('div', { key: 'v-' + (loginOpen ? 'login' : (view ? 'd' : tab)), className: 'xq-view' }, content)])
    }

    // ---------- 嵌入式主面板（conversation.input.dock）：输入框上方一整行 ----------
    // DockGate 常驻挂载：负责 hydrate + 订阅 ui，open=false 时渲染 null。
    // 不能把开关写在槽位 render 闭包里——槽位函数不会因 ui 变化而重新执行。
    function DockGate() {
      const [, force] = React.useState(0)
      React.useEffect(function () {
        let alive = true
        call('ui.get', {}).then(function (d) {
          if (!alive) return
          if (d && d.tab && !ui.tabTouched) ui.set({ tab: d.tab })
          if (d && typeof d.open === 'boolean' && !ui.openTouched) ui.set({ open: d.open })
          if (d && d.badgePos && isFinite(Number(d.badgePos.x)) && isFinite(Number(d.badgePos.y))) {
            // 恢复位置时钳制到当前视口内（视口缩小/分辨率变化后防止徽章落到屏幕外）
            // maxX 必须按徽章实际宽度算：区域模式宽达 480px，固定 -140 会让宽徽章右缘出屏
            const vp = viewport()
            const effW = (typeof d.badgeW === 'number' && isFinite(d.badgeW) && d.badgeW >= 120)
              ? Math.min(d.badgeW, 480) : 320
            const maxX = (vp ? vp.w : 1200) - effW - 4
            const maxY = (vp ? vp.h : 800) - 60
            const cx = Math.min(Math.max(4, Number(d.badgePos.x)), Math.max(4, maxX))
            const cy = Math.min(Math.max(4, Number(d.badgePos.y)), Math.max(4, maxY))
            ui.set({ badgePos: { x: cx, y: cy } })
            // 钳制确有修正时立即落盘：否则 host 里残留越屏值，每次加载重钳一遍
            // （面板关闭时无 DockPanel 订阅者代为落盘）
            if (cx !== Number(d.badgePos.x) || cy !== Number(d.badgePos.y)) saveUi()
          }
          if (d && typeof d.dockH === 'number' && isFinite(d.dockH)) {
            ui.set({ dockH: d.dockH })
          }
          if (d && typeof d.badgeW === 'number' && isFinite(d.badgeW)) {
            ui.set({ badgeW: d.badgeW })
          }
          ui.set({ hydrated: true })
        }).catch(function () { ui.set({ hydrated: true }) })
        const off = ui.subscribe(function () { force(function (x) { return x + 1 }) })
        return function () { alive = false; off() }
      }, [])
      if (!ui.hydrated || !ui.open) return null
      return el(DockPanel, null)
    }

    function DockPanel() {
      const [, force] = React.useState(0)
      const [tick, setTick] = React.useState(0)
      React.useEffect(function () {
        const off = ui.subscribe(function () { if (ui.hydrated) saveUi(); force(function (x) { return x + 1 }) })
        return off
      }, [])
      // 每分钟重算一次交易时段提示
      React.useEffect(function () {
        const stop = ctx.interval(function () { setTick(function (x) { return x + 1 }) }, 60000)
        return function () { if (stop) stop() }
      }, [])
      function onDown(e) {
        if (e.pointerType === 'mouse' && e.button !== 0) return
        dockResize.active = true
        dockResize.startY = e.clientY
        dockResize.startH = ui.dockH || defaultDockH()
        // 拖动期间直改 DOM（不触发 React 重渲染），松手才提交一次状态
        try {
          const dock = e.currentTarget.closest('.xq-dock')
          dockResize.body = dock ? dock.querySelector('.xq-dock-body') : null
          if (dockResize.body) dockResize.body.style.transition = 'none'
          document.body.style.cursor = 'ns-resize'
          document.body.style.userSelect = 'none'
        } catch (err) { /* ignore */ }
        try { e.currentTarget.setPointerCapture(e.pointerId) } catch (err) { /* ignore */ }
      }
      function onMove(e) {
        if (!dockResize.active || !dockResize.body) return
        const vp = viewport()
        const maxH = Math.round((vp ? vp.h : 800) * 0.85)
        let h = dockResize.startH + (e.clientY - dockResize.startY)
        h = Math.min(Math.max(160, h), Math.min(maxH, 1200))
        dockResize.h = h
        dockResize.body.style.height = h + 'px'   // 直接写样式，逐帧零渲染
      }
      function onUp(e) {
        if (dockResize.active && dockResize.body) {
          dockResize.body.style.transition = ''
          dockResize.body.style.height = ''
          document.body.style.cursor = ''
          document.body.style.userSelect = ''
          if (dockResize.h) ui.set({ dockH: dockResize.h })   // 松手一次性提交
        }
        dockResize.active = false
        dockResize.h = 0
        try { if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId) } catch (err) { /* ignore */ }
      }
      function defaultDockH() {
        try { if (typeof window !== 'undefined' && window.innerHeight) return Math.round(window.innerHeight * 0.52) } catch (e) { /* ignore */ }
        return 420
      }
      const bodyStyle = ui.dockH ? { height: ui.dockH + 'px' } : null
      return el('div', { className: 'xq-dock', 'data-testid': 'xq-dock' }, [
        el('div', { key: 'head', className: 'xq-dock-head' }, [
          el('span', { key: 'logo', className: 'xq-logo' }, [el('b', { key: 'b' }, '雪球'), ' mini']),
          el('span', { key: 'st', className: 'xq-status', title: 'A股/港股/美股交易时段（本地时区推算，不含节假日）' }, sessionsText() || '行情面板'),
          el('span', { key: 'hint', className: 'xq-update' }, '已嵌入输入框上方 · Esc 收起'),
          el('span', { key: 'sp', className: 'xq-spacer' }),
          el('button', { key: 'min', className: 'xq-btn-mini', title: '收起（点右下角徽章重新打开）', onClick: function () { ui.set({ open: false }) } }, '收起 —')
        ]),
        el('div', { key: 'body', className: 'xq-dock-body', style: bodyStyle }, [
          el(XueqiuPanel, { key: 'panel' })
        ]),
        el('div', {
          key: 'rs', className: 'xq-dock-resize', title: '拖动调整面板高度（双击复位）',
          onPointerDown: onDown, onPointerMove: onMove, onPointerUp: onUp, onPointerCancel: onUp,
          onDoubleClick: function () { ui.set({ dockH: null }) }
        }, [el('span', { key: 'g' }, null)])
      ])
    }

    // ---------- 迷你悬浮徽章（shell.overlay）：可拖动、右下角手柄调宽度 ----------
    // 形态 C：默认区域模式（320px 宽，前 12 只自选静态平铺换行）；⤡ 手柄可调宽 120–480px，双击复位 320。
    // 悬停弹层已砍掉：速览靠拉宽徽章，完整功能点徽章开面板。
    function MiniBadge() {
      const [idx, setIdx] = React.useState([])
      const [top, setTop] = React.useState([])
      const [mOpen, setMOpen] = React.useState(true)
      const [dataTime, setDataTime] = React.useState(null)
      const [, force] = React.useState(0)

      React.useEffect(function () {
        let alive = true
        // P3：全部数据接共享行情流（原徽章自有 30s watchlist+quote 轮询取消——
        // 面板关、开市时上游请求 4/min → 共享流 3/min 内已含；休市另有 60s 节流）。
        // top 12 按 watchlistRef 顺序还原（共享流符号表是排序后的）。
        const offStream = subscribeQuotes(function (list, status) {
          if (!alive) return
          const idxRows = []
          const bySym = {}
          for (let i = 0; i < list.length; i++) {
            const q = list[i]
            if (INDEX_SET[q.symbol]) idxRows.push(q)
            else bySym[q.symbol] = q
          }
          const ordered = []
          const wl = watchlistRef.symbols
          for (let i = 0; i < wl.length && ordered.length < 12; i++) {
            const q = bySym[wl[i]]
            if (q) ordered.push(q)
          }
          setIdx(idxRows)
          setTop(ordered)
          setMOpen(status === 5 || status === 6)
          setDataTime(maxQuoteTime(idxRows))   // 头部标指数最新时刻（quote 自带 timestamp，A 股口径）
        })
        const off = ui.subscribe(function () { force(function (x) { return x + 1 }) })
        return function () {
          alive = false; if (offStream) offStream(); off()
        }
      }, [])

      // 挂载后与视口变化时按真实渲染尺寸钳制徽标位置：
      // DockGate 恢复时只能按 badgeW 估算宽度（不含边框/极限情况），且窗口缩小后
      // 旧坐标可能落到屏幕外——这里用 offsetWidth 实测值兜底，保证徽标永远可见
      const badgeRef = React.useRef(null)
      function clampBadge() {
        const node = badgeRef.current
        if (!node || !ui.badgePos) return
        const w = node.offsetWidth || 0
        const h = node.offsetHeight || 0
        if (!w) return
        const vp = viewport()
        if (!vp) return
        const x = Math.min(Math.max(4, Number(ui.badgePos.x)), Math.max(4, vp.w - w - 4))
        const y = Math.min(Math.max(4, Number(ui.badgePos.y)), Math.max(4, vp.h - h - 4))
        if (x !== ui.badgePos.x || y !== ui.badgePos.y) ui.set({ badgePos: { x: x, y: y } })
      }
      // 每次渲染后钳制：数据异步到达→徽章长高→重渲染，逐渲染钳制无时序死角
      // （仅依赖挂载一次/ResizeObserver 的方案在慢环境漏过"渲染后才长高"的场景，CI 实测踩坑）。
      // ui.set 仅在有变更时触发下一次渲染，收敛后不再循环。
      React.useLayoutEffect(clampBadge)
      React.useEffect(function () {
        window.addEventListener('resize', clampBadge)
        let ro = null
        try {
          const node = badgeRef.current
          ro = new ResizeObserver(function () { clampBadge() })
          if (node) ro.observe(node)
        } catch (e) { /* 无 ResizeObserver 时退化为 resize 事件 + 每渲染钳制 */ }
        return function () {
          try { window.removeEventListener('resize', clampBadge) } catch (e) { /* ignore */ }
          try { if (ro) ro.disconnect() } catch (e) { /* ignore */ }
        }
      }, [])

      function onDown(e) {
        if (e.pointerType === 'mouse' && e.button !== 0) return
        badgeDrag = { x: e.clientX, y: e.clientY }
        badgeMoved = false
        try { e.currentTarget.setPointerCapture(e.pointerId) } catch (err) { /* ignore */ }
      }
      function onMove(e) {
        if (!badgeDrag) return
        const dx = e.clientX - badgeDrag.x, dy = e.clientY - badgeDrag.y
        if (Math.abs(dx) + Math.abs(dy) > 4) badgeMoved = true
        if (!badgeMoved) return
        const vp = viewport()
        const w = e.currentTarget.offsetWidth || 160
        const h = e.currentTarget.offsetHeight || 30
        let x = e.clientX - w / 2
        let y = e.clientY - h / 2
        x = Math.min(Math.max(4, x), (vp ? vp.w : 1200) - w - 4)
        y = Math.min(Math.max(4, y), (vp ? vp.h : 800) - h - 4)
        badgeDrag.x = x + w / 2
        badgeDrag.y = y + h / 2
        badgeDrag.pos = { x: x, y: y }
        e.currentTarget.style.left = x + 'px'
        e.currentTarget.style.top = y + 'px'
        e.currentTarget.style.right = 'auto'
        e.currentTarget.style.bottom = 'auto'
      }
      function onUp(e) {
        const moved = badgeMoved
        const pos = badgeDrag ? badgeDrag.pos : null
        badgeDrag = null
        badgeMoved = false
        try { if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId) } catch (err) { /* ignore */ }
        if (!moved) {
          ui.set({ open: !ui.open })
          try { subscribeQuotes.trigger() } catch (e) { /* ignore */ }   // 打开面板立即拉一轮（自选>12 只时 13+ 只不再等下一 tick）
          return
        }
        if (pos) {
          ui.set({ badgePos: pos })   // 松手一次性提交
          saveUi()   // 落盘（debounce）——徽章交互常态发生在面板关闭时，DockPanel 未挂载、无订阅者代为落盘
        }
      }

      // ---- 宽度调节手柄：横向拖动改变徽章宽度（120–480px），松手持久化；双击复位为单行条 ----
      const gripDrag = React.useRef(null)
      function onGripDown(e) {
        if (e.pointerType === 'mouse' && e.button !== 0) return
        e.stopPropagation()   // 不触发徽章移动
        try { e.currentTarget.setPointerCapture(e.pointerId) } catch (err) { /* ignore */ }
        const base = ui.badgeW || (e.currentTarget.parentElement ? e.currentTarget.parentElement.offsetWidth : 200)
        gripDrag.current = { startX: e.clientX, baseW: base }
      }
      function onGripMove(e) {
        if (!gripDrag.current) return
        e.stopPropagation()
        const vp = viewport()
        const maxW = Math.min(480, (vp ? vp.w : 1200) - 24)
        const w = Math.min(Math.max(120, gripDrag.current.baseW + (e.clientX - gripDrag.current.startX)), maxW)
        ui.set({ badgeW: w })   // 拖动过程实时反馈（内存态，松手才落盘）
      }
      function onGripUp(e) {
        if (!gripDrag.current) return
        e.stopPropagation()
        gripDrag.current = null
        try { if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId) } catch (err) { /* ignore */ }
        saveUi()   // 落盘（debounce）
      }
      function onGripDblClick(e) {
        e.stopPropagation()
        ui.set({ badgeW: null })   // 复位为默认区域宽度（320px）
        saveUi()
      }

      // 默认区域模式：自选静态平铺（badgeW 未设置时用默认宽 320px；双击手柄回到 320 而非单行）
      const effW = (ui.badgeW !== null && ui.badgeW !== undefined) ? ui.badgeW : 320
      // 区域模式：前 12 只全部平铺（换行）；单行模式：轮动页（页码指示）
      function wItem(q) {
        return el('span', { key: 'w-' + q.symbol, className: 'xq-witem', 'data-testid': 'xq-wgrid-item', title: (q.name || q.symbol) + ' ' + fmt(q.current) + (q.percent !== undefined ? '  ' + fmtPct(q.percent) : '') + (typeof q.timestamp === 'number' && isFinite(q.timestamp) ? '  · ' + fmtTime(q.timestamp) : '') }, [
          el('span', { key: 'n', className: 'xq-badge-hint' }, (q.name || q.symbol) + ' '),
          el('span', { key: 'p', className: 'xq-badge-val ' + colorOf(q.percent) }, fmtPct(q.percent))
        ])
      }
      // 指数区：4 指数两列（上证 深证 创业 科创50），有自选时作为区域头部，无自选时即主体
      function idxRow(q) {
        return el('span', { key: 'ix-' + q.symbol, className: 'xq-idxrow', 'data-testid': 'xq-idxrow', title: (q.name || q.symbol) + ' ' + fmt(q.current) + (typeof q.timestamp === 'number' && isFinite(q.timestamp) ? '  · ' + fmtTime(q.timestamp) : '') }, [
          el('span', { key: 'n', className: 'xq-badge-hint' }, (q.name || q.symbol)),
          el('span', { key: 'p', className: 'xq-badge-val ' + colorOf(q.percent) }, fmtPct(q.percent))
        ])
      }
      const idxEls = el('div', { key: 'idx', className: 'xq-idxgrid' }, idx.map(idxRow))
      const bodyEls = top.length
        ? el('div', { key: 'wg', className: 'xq-wgrid' }, top.map(wItem))
        : null
      const style = ui.badgePos
        ? { left: ui.badgePos.x, top: ui.badgePos.y, right: 'auto', bottom: 'auto' }
        : {}
      style.maxWidth = effW + 'px'
      style.width = effW + 'px'

      const badgeEl = el('div', {
        ref: badgeRef,
        className: 'xq-badge', 'data-testid': 'xq-badge',
        style: style,
        title: '点击开合行情面板 · 拖动调整位置 · 右下角 ⤡ 调宽度（双击复位）',
        role: 'button', tabIndex: 0, 'aria-label': '行情区域：点击或按回车开合面板',
        onKeyDown: function (e) {
          // a11y 最小集（2026-12-15 审查 F5）：键盘开合与点击同语义（拖拽仍为 pointer 专属）
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            ui.set({ open: !ui.open })
            try { subscribeQuotes.trigger() } catch (e2) { /* ignore */ }
          }
        },
        onPointerDown: onDown, onPointerMove: onMove, onPointerUp: onUp,
        // 触屏被系统手势抢占时只清理复位：误走 onUp 的 !moved 分支会 toggle 面板开合
        onPointerCancel: function () { badgeDrag = null; badgeMoved = false }
      }, [
        el('div', { key: 'hd', className: 'xq-badge-hd', 'data-testid': 'xq-badge-hd' }, [
          el('span', { key: 'logo' }, [el('b', { key: 'b' }, '雪球'), 'mini']),
          el('span', { key: 'st', className: 'xq-status' + (aSession() === '盘中' ? ' xq-live' : ''), title: sessionsText() }, (function () { var s = aSession(); return s === '盘中' ? '● 盘中' : (s || (mOpen ? '● 盘中' : '休市')) })()),
          dataTime ? el('span', {
            key: 'dt', className: 'xq-datatime', 'data-testid': 'xq-datatime',
            title: '指数行情时刻（quote 自带 timestamp，按本机时区显示）'
          }, fmtTime(dataTime)) : null,
          el('span', { key: 'sp', className: 'xq-spacer' }),
          el('span', { key: 'ct', className: 'xq-caret' }, ui.open ? '▾' : '▴')
        ]),
        idxEls,
        bodyEls,
        el('span', {
          key: 'grip', className: 'xq-badge-grip', 'data-testid': 'xq-badge-grip', title: '拖动调宽度 · 双击复位',
          onPointerDown: onGripDown, onPointerMove: onGripMove, onPointerUp: onGripUp, onPointerCancel: onGripUp,
          onDoubleClick: onGripDblClick
        }, '⤡')
      ])
      return el('div', { style: { display: 'contents' } }, [badgeEl])
    }

    // ---------- 底部指数条（会话页，输入框下方氛围行） ----------
    function Ticker() {
      const [indices, setIndices] = React.useState([])
      React.useEffect(function () {
        // 指数条接入共享轮询层（原 30s 自有轮询；隐藏暂停/回前台刷新由共享层统一处理）。
        // 只取指数：共享流是 指数∪自选 全量，不过滤会把自选股混进氛围行
        // （P3 合并时漏掉过滤的回归，2026-12-16 用户实证修复）
        return subscribeQuotes(function (list) { setIndices(splitQuotes(list).idxRows) })
      }, [])
      if (!indices.length) return null
      const kids = indices.map(function (q) {
        return el('span', { key: q.symbol, className: 'xq-tick' }, [
          el('span', { key: 'n', className: 'xq-tick-name' }, q.name),
          el('span', { key: 'c', className: 'xq-tick-cur ' + colorOf(q.percent) }, fmt(q.current)),
          el('span', { key: 'p', className: colorOf(q.percent) }, fmtPct(q.percent))
        ])
      })
      return el('div', { className: 'xq-ticker', onClick: function () { ui.set({ open: true }); try { subscribeQuotes.trigger() } catch (e) { /* ignore */ } } }, kids)
    }

    // 工具卡片共用（四卡同构接缝）：useToolResult 解析 block（useMemo 缓存，流式更新重渲染
    // 不重复 JSON.parse），r 为空时给统一占位；tvHead 构造头部行（标题 + pills）。
    // 各卡自身的 error/空列表文案有差异，仍留在卡片内。
    function useToolResult(block) {
      const r = React.useMemo(function () { return xqParseResult(block) }, [block])
      const placeholder = r ? null : el('div', { className: 'xq-tv-shell' }, block && block.kind ? '结果不可读' : '查询中…')
      return { r: r, placeholder: placeholder }
    }
    function tvHead(title, pills) {
      return el('div', { key: 'h', className: 'xq-tv-head' }, [
        el('span', { key: 't', className: 'xq-tv-title' }, title)
      ].concat(pills))
    }

    function QuoteCard(props) {
      const block = props.block
      const tr = useToolResult(block)
      if (tr.placeholder) return tr.placeholder
      const r = tr.r
      const list = Array.isArray(r.list) ? r.list : []
      if (!list.length) return el('div', { className: 'xq-tv-shell' }, '无行情数据（检查代码，或先用 xueqiu_search 查代码）')
      return el('div', { className: 'xq-tv-shell' }, [
        tvHead('雪球行情', [
          el('span', { key: 'n', className: 'xq-tv-pill' }, list.length + ' 只'),
          r.status ? el('span', { key: 's', className: 'xq-tv-pill' }, r.status) : null
        ]),
        el('div', { key: 'b', className: 'xq-tv-table' }, list.map(function (q) {
          const up = Number(q.percent) > 0, dn = Number(q.percent) < 0
          return el('div', { key: q.symbol, className: 'xq-tv-row' }, [
            el('span', { key: 'n', className: 'xq-tv-name' }, [
              String(q.name || ''),
              el('span', { key: 'c', className: 'xq-tv-code' }, ' ' + String(q.symbol || ''))
            ]),
            el('span', { key: 'p', className: 'xq-tv-price ' + (up ? 'xq-up' : dn ? 'xq-down' : '') }, fmt(q.current)),
            el('span', { key: 'g', className: 'xq-tv-pct ' + (up ? 'xq-up' : dn ? 'xq-down' : '') },
              fmtPct(q.percent))
          ])
        }))
      ])
    }

    function KlineCard(props) {
      const block = props.block
      const tr = useToolResult(block)
      if (tr.placeholder) return tr.placeholder
      const r = tr.r
      if (r.error) return el('div', { className: 'xq-tv-shell' }, String(r.error))
      const rows = Array.isArray(r.rows) ? r.rows : []
      if (!rows.length) return el('div', { className: 'xq-tv-shell' }, '无K线数据')
      const first = rows[0], last = rows[rows.length - 1]
      const chgPct = Number(first.close) ? (Number(last.close) - Number(first.close)) / Number(first.close) * 100 : 0
      // 复用面板蜡烛图（rows 字段兼容：卡片 rows 已含 open/high/low/close/volume）
      return el('div', { className: 'xq-tv-shell' }, [
        tvHead(String(r.symbol || ''), [
          el('span', { key: 'p', className: 'xq-tv-pill' }, PERIOD_LABELS[r.period] || r.period || '日K'),
          el('span', { key: 'n', className: 'xq-tv-pill' }, rows.length + ' 根'),
          rows.length > 1 ? el('span', { key: 'd', className: 'xq-tv-pill' },
            String(first.time || '').slice(0, 10) + ' → ' + String(last.time || '').slice(0, 10)) : null,
          el('span', { key: 'g', className: 'xq-tv-pct ' + (chgPct > 0 ? 'xq-up' : chgPct < 0 ? 'xq-down' : ''), style: { marginLeft: 'auto' } },
            fmt(last.close) + '  ' + (chgPct >= 0 ? '+' : '') + chgPct.toFixed(2) + '%')
        ]),
        el(LazyKline, { key: 'c' + rows.length, symbol: String(r.symbol || ''), rows: rows })
      ])
    }

    // R1 修复：工具卡片是会话消息的一部分，GUI 不卸载历史消息——每卡一个 canvas（DPR2 下 ~3.4MB）
    // 随对话线性累积。离屏时卸载图表换占位（canvas/实例释放），回视口重挂；首屏卡片保持即挂。
    function LazyKline(props) {
      const wrap = React.useRef(null)
      const [visible, setVisible] = React.useState(true)   // 首屏乐观挂载，IntersectionObserver 到位后校正
      React.useEffect(function () {
        const node = wrap.current
        if (!node || typeof IntersectionObserver === 'undefined') return
        const io = new IntersectionObserver(function (es) {
          setVisible(es[0] && es[0].isIntersecting)
        }, { rootMargin: '200px' })
        io.observe(node)
        return function () { io.disconnect() }
      }, [])
      return el('div', { ref: wrap, className: 'xq-klc-lazy', style: { minHeight: visible ? 0 : '120px' } },
        visible
          ? el(KlineChart, { symbol: props.symbol, rows: props.rows, live: false })
          : el('div', { className: 'xq-klc-ph', style: { display: 'flex', alignItems: 'center', justifyContent: 'center', height: '120px', color: 'var(--dsw-alias-label-tertiary)', fontSize: '12px' } },
              '↕ 图表已休眠（滚入视口自动恢复）'))
    }

    function HotCard(props) {
      const block = props.block
      const tr = useToolResult(block)
      if (tr.placeholder) return tr.placeholder
      const r = tr.r
      const list = Array.isArray(r.list) ? r.list : []
      if (!list.length) return el('div', { className: 'xq-tv-shell' }, '无热榜数据')
      const mk = { cn: 'A股', hk: '港股', us: '美股', global: '全球' }
      return el('div', { className: 'xq-tv-shell' }, [
        tvHead('雪球热榜', [
          el('span', { key: 'm', className: 'xq-tv-pill' }, mk[r.market] || r.market || 'A股'),
          el('span', { key: 'n', className: 'xq-tv-pill' }, list.length + ' 只')
        ]),
        el('div', { key: 'b', className: 'xq-tv-table' }, list.map(function (h, i) {
          const up = Number(h.percent) > 0, dn = Number(h.percent) < 0
          const rc = Number(h.rank_change)
          return el('div', { key: h.symbol || i, className: 'xq-tv-row' }, [
            el('span', { key: 'r', className: 'xq-tv-rank' }, String(i + 1)),
            el('span', { key: 'n', className: 'xq-tv-name' }, [
              String(h.name || ''),
              el('span', { key: 'c', className: 'xq-tv-code' }, ' ' + String(h.symbol || ''))
            ]),
            rc > 0 ? el('span', { key: 'rc', className: 'xq-tv-rankup', title: '热度排名上升' }, '↑' + rc) :
              rc < 0 ? el('span', { key: 'rc', className: 'xq-tv-rankdn', title: '热度排名下降' }, '↓' + (-rc)) : null,
            el('span', { key: 'p', className: 'xq-tv-price ' + (up ? 'xq-up' : dn ? 'xq-down' : '') }, fmt(h.current)),
            el('span', { key: 'g', className: 'xq-tv-pct ' + (up ? 'xq-up' : dn ? 'xq-down' : '') },
              fmtPct(h.percent))
          ])
        }))
      ])
    }

    function NewsCard(props) {
      const block = props.block
      const tr = useToolResult(block)
      if (tr.placeholder) return tr.placeholder
      const r = tr.r
      const items = Array.isArray(r.items) ? r.items : []
      if (!items.length) return el('div', { className: 'xq-tv-shell' }, '无快讯')
      return el('div', { className: 'xq-tv-shell' }, [
        tvHead('雪球快讯', [
          el('span', { key: 'n', className: 'xq-tv-pill' }, items.length + ' 条')
        ]),
        el('div', { key: 'b', className: 'xq-tv-news' }, items.map(function (n, i) {
          const t = String(n.time || '')
          return el('div', { key: n.id || i, className: 'xq-tv-item' + (n.mark === 1 ? ' xq-tv-mark' : '') }, [
            el('span', { key: 'tm', className: 'xq-tv-time' }, t.slice(11, 16) || t.slice(5, 16)),
            el('span', { key: 'tx', className: 'xq-tv-text' }, [
              n.mark === 1 ? el('b', { key: 'm', className: 'xq-tv-flag' }, '重要 ') : null,
              String(n.text || '')
            ])
          ])
        }))
      ])
    }

    // ---------- 注册 ----------
    const slots = ctx.get('slots')
    if (slots === undefined) return
    slots.inject('tool.call.toolview', function () {
      return slots.register(
        { name: 'tool.call.toolview', key: 'xueqiu_quote' },
        function (props) { return el(QuoteCard, props) }
      )
    })
    slots.inject('tool.call.toolview', function () {
      return slots.register(
        { name: 'tool.call.toolview', key: 'xueqiu_kline' },
        function (props) { return el(KlineCard, props) }
      )
    })
    slots.inject('tool.call.toolview', function () {
      return slots.register(
        { name: 'tool.call.toolview', key: 'xueqiu_hot' },
        function (props) { return el(HotCard, props) }
      )
    })
    slots.inject('tool.call.toolview', function () {
      return slots.register(
        { name: 'tool.call.toolview', key: 'xueqiu_news' },
        function (props) { return el(NewsCard, props) }
      )
    })
    slots.inject('conversation.input.dock', function () {
      return slots.register(
        { name: 'conversation.input.dock', id: 'xueqiu-panel', order: 30 },
        function () { return el(DockGate, null) }
      )
    })
    slots.inject('shell.overlay', function () {
      return slots.register(
        { name: 'shell.overlay', id: 'xueqiu-badge' },
        function () { return el(MiniBadge, null) }
      )
    })
    slots.inject('conversation.composer.dock', function () {
      return slots.register(
        { name: 'conversation.composer.dock', id: 'xueqiu-ticker', order: 1 },
        function () { return el(Ticker, null) }
      )
    })

  }
}
