// src/host/normalize.js — 上游响应 → 面板/工具消费的字段子集（白名单式裁剪）。
// nz 必须显式导入：P4 前靠 gen-static 拼接共享作用域侥幸成立，src/index.js 改再导出后
// 各模块为独立 ESM 作用域，漏 import 直接 'nz is not defined'（CI 冒烟当场抓获）。

import { nz } from './util.js'

export function pickQuote(q) {
  if (!q) return null
  return {
    symbol: nz(q.symbol), name: nz(q.name), code: nz(q.code), exchange: nz(q.exchange), type: nz(q.type),
    current: nz(q.current), percent: nz(q.percent), chg: nz(q.chg),
    open: nz(q.open), last_close: nz(q.last_close), high: nz(q.high), low: nz(q.low),
    volume: nz(q.volume), amount: nz(q.amount), turnover_rate: nz(q.turnover_rate),
    market_capital: nz(q.market_capital), float_market_capital: nz(q.float_market_capital),
    volume_ratio: nz(q.volume_ratio), amplitude: nz(q.amplitude), current_year_percent: nz(q.current_year_percent),
    pe_ttm: nz(q.pe_ttm), pe_lyr: nz(q.pe_lyr), pe_forecast: nz(q.pe_forecast), pb: nz(q.pb), eps: nz(q.eps),
    dividend_yield: nz(q.dividend_yield), high52w: nz(q.high52w), low52w: nz(q.low52w),
    limit_up: nz(q.limit_up), limit_down: nz(q.limit_down), status: nz(q.status),
    timestamp: nz(q.timestamp)   // 上游行情感知时刻（毫秒时间戳）：数据时间标注 + 模型判新鲜度用（2026-12-22）
  }
}

export function mapKline(data) {
  const d = data && data.data ? data.data : null
  if (!d || !d.column || !d.item) return { rows: [] }
  const idx = {}
  for (let i = 0; i < d.column.length; i++) idx[d.column[i]] = i
  const rows = d.item.map(function (it) {
    return {
      timestamp: it[idx.timestamp], open: it[idx.open], high: it[idx.high],
      low: it[idx.low], close: it[idx.close], volume: it[idx.volume],
      amount: it[idx.amount], percent: it[idx.percent], chg: it[idx.chg],
      turnoverrate: it[idx.turnoverrate], pe: it[idx.pe], pb: it[idx.pb],
      market_capital: it[idx.market_capital]
    }
  })
  return { rows: rows }
}

export function mapPosts(list) {
  if (!Array.isArray(list)) return []
  return list.map(function (p) {
    let text = p.description || p.text || ''
    text = String(text).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 200)
    return {
      id: p.id, title: p.title || '', text: text,
      created_at: p.created_at, reply_count: p.reply_count, fav_count: p.fav_count,
      view_count: p.view_count, target: p.target,
      user: p.user ? { id: p.user.id, screen_name: p.user.screen_name, followers_count: p.user.followers_count } : null
    }
  })
}

export function mapKOL(arr) {
  if (!Array.isArray(arr)) return []
  return arr.map(function (u) {
    return {
      id: u.id, screen_name: u.screen_name, description: u.description || '',
      followers_count: u.followers_count, status_count: u.status_count,
      verified: u.verified, verified_description: u.verified_description,
      profile: u.profile, profile_image_url: u.profile_image_url
    }
  })
}

export function mapFinance(list) {
  if (!Array.isArray(list)) return []
  return list.map(function (r) {
    function v(key) { return (r[key] && r[key][0] !== undefined) ? r[key][0] : null }
    return {
      report_name: r.report_name, report_date: r.report_date,
      avg_roe: v('avg_roe'), basic_eps: v('basic_eps'),
      gross_selling_rate: v('gross_selling_rate'), net_selling_rate: v('net_selling_rate'),
      operating_income_yoy: v('operating_income_yoy'), net_profit_atsopc_yoy: v('net_profit_atsopc_yoy'),
      asset_liab_ratio: v('asset_liab_ratio'), current_ratio: v('current_ratio'),
      total_revenue: v('total_revenue'), net_profit_atsopc: v('net_profit_atsopc'),
      np_per_share: v('np_per_share'), operate_cash_flow_ps: v('operate_cash_flow_ps')
    }
  })
}
