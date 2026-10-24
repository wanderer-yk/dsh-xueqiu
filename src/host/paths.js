// src/host/paths.js — 纯路径/结构推导：稳定状态目录与云端自选默认组合 pid。

export function stableStateDir() {
  try {
    const env = (typeof process !== 'undefined' && process && process.env) || {}
    const base = env.DSH_HOME || ((env.HOME || env.USERPROFILE) ? (env.HOME || env.USERPROFILE) + '/.dsh' : '')
    return base ? String(base).replace(/[/\\]+$/, '') + '/dsh-xueqiu' : ''
  } catch (e) { return '' }
}

// 云端自选股：默认组合 pid 探测 + 股票列表（读端点，pysnowball api_ref 同款）
// 真实账号的默认自选在 stocks 系统分类里（负数 pid，「全部」id=-1 含沪深/港/美股全部），
// portfolios 字段仅在老接口形态/个人组合账号出现，作为回退。
export function pickCloudPid(data) {
  const cats = data.stocks || []
  for (let i = 0; i < cats.length; i++) {
    const c = cats[i]
    if (c && (c.name === '全部' || c.id === -1) && (c.pid || c.id)) return c.pid || c.id
  }
  if (cats.length && cats[0] && (cats[0].pid || cats[0].id)) return cats[0].pid || cats[0].id
  const portfolios = data.portfolios || []
  const def = portfolios[0] || null
  return def ? (def.pid || def.id || def.portfolio_id || null) : null
}
