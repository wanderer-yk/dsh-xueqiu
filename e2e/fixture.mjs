// fixture：自动关遮罩（addLocatorHandler）+ 中英文双语 helper（参照 dsh-file-review）。
import path from 'node:path'
import { test as base, expect } from '@playwright/test'

// dsh 宿主 UI 会弹的遮罩：Preview Notice / 首跑向导——出现即自动点掉（中英文实例都覆盖）
const OVERLAYS = [
  {
    dialog: /^(?:Preview Notice|预览版说明)$/,
    button: /^(?:Continue|继续)$/,
  },
  {
    dialog: /^workbench/i,
    button: /^(?:Standard mode|标准模式)$/,
  },
]

export const test = base.extend({
  page: async ({ page }, use) => {
    for (const { dialog, button } of OVERLAYS) {
      const dlg = page.getByRole('dialog', { name: dialog })
      await page.addLocatorHandler(dlg, async () => {
        const btn = dlg.getByRole('button', { name: button }).first()
        try {
          // Continue 在 "Loading models..." 期间是 disabled 的（实测 flaky 根源）——
          // 等 enabled 再点；若对话框自行消失或按钮永不启用则放行，交由兜底流程
          await btn.waitFor({ state: 'visible', timeout: 5000 })
          await expect.poll(() => btn.isEnabled().catch(() => false), { timeout: 20_000 }).toBe(true)
          await btn.click({ timeout: 3000 })
        } catch { /* 消失/超时均放行 */ }
      })
    }
    // 崩塌检测（参照 dsh-sidenote）：任何测试期间出现未捕获页面异常即判失败——
    // 挂载冒烟与回归合一，无需专门的"无崩溃"测试
    const pageErrors = []
    page.on('pageerror', (e) => pageErrors.push(String(e)))
    await use(page)
    if (pageErrors.length > 0) {
      throw new Error(`页面未捕获异常（${pageErrors.length} 处）: ${pageErrors[0].slice(0, 200)}`)
    }
  },
})

// 插件选择器单一真源：data-testid 锚点（src/client/plugin.js 埋点，样式改动不影响）
// 兼容回退：旧 dsh 版本上插件产物未重新生成时可用样式类（按需切换）
export const sel = {
  badge: '[data-testid=xq-badge]',
  badgeHd: '[data-testid=xq-badge-hd]',
  badgeGrip: '[data-testid=xq-badge-grip]',
  dock: '[data-testid=xq-dock]',
  tab: '[data-testid=xq-tab]',
  hotRow: '[data-testid=xq-hot-row]',
  dockInput: '[data-testid=xq-dock] input',
}

export const names = {
  newSession: /^(?:New Session|新会话)$/,
  continue: /^(?:Continue|继续)$/,
}

// 点开已有会话——徽章的拖拽/落盘链路需要真实会话视图。
// 实证（2026-12-14 无头对照）：点 "New Session" 无效（面板 dock 会挂载但拖拽不生效），
// 必须展开侧边栏树并点开叶子会话。
// 稳定化：每轮"关遮罩 → 展开树 → 点叶子"后验证会话 composer 出现，未验证成功整轮重试。
// 会话视图证据 = Chat/对话 tab 出现（空会话的 composer 措辞与欢迎页不同，不可靠；
// 而 Chat tab 只在真实会话视图渲染——且拖拽链路在空会话视图同样生效，实证 2026-12-14）
export async function openConversation(page) {
  let lastError = 'never-ran'
  for (let round = 0; round < 4; round++) {
    // 关遮罩（标准模式/继续，双语）
    await page.evaluate(() => {
      document.querySelectorAll('button').forEach((b) => {
        const t = (b.textContent || '').replace(/\s+/g, '')
        if (t.includes('标准模式') || t.includes('Standardmode')) b.click()
      })
      const cont = Array.from(document.querySelectorAll('button')).find((b) => /^(继续|Continue)$/.test((b.textContent || '').trim()))
      if (cont) cont.click()
    })
    // 展开折叠分组，收集叶子
    let leaves = []
    try {
      await page.waitForFunction(() => {
        document.querySelectorAll('[role=treeitem][aria-expanded=false]').forEach((g) => {
          g.dispatchEvent(new MouseEvent('click', { bubbles: true }))
        })
        const items = Array.from(document.querySelectorAll('[role=treeitem]'))
        return items.some((e) => !e.querySelector('[role=treeitem]'))
      }, undefined, { timeout: 8000 })
      leaves = await page.evaluate(() => {
        const items = Array.from(document.querySelectorAll('[role=treeitem]'))
        return items.filter((e) => !e.querySelector('[role=treeitem]'))
      })
    } catch (e) { lastError = 'no-leaf: ' + String(e).slice(0, 80) }
    // 从最后一个叶子起逐个点，Chat tab 出现即成功（全程在页内执行——
    // evaluate 返回的元素是序列化副本，拿到外层不是 Locator）
    const result = await page.evaluate(async () => {
      const items = Array.from(document.querySelectorAll('[role=treeitem]'))
      const leaves = items.filter((e) => !e.querySelector('[role=treeitem]'))
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
      for (let i = leaves.length - 1; i >= 0; i--) {
        leaves[i].dispatchEvent(new MouseEvent('click', { bubbles: true }))
        for (let t = 0; t < 10; t++) {
          await sleep(500)
          if (document.querySelector('[role=tab]')) return 'opened'
        }
      }
      return 'no-tab'
    })
    if (result === 'opened') {
      await page.waitForTimeout(2000) // 会话视图稳定（面板挂载/数据填充）
      return
    }
    lastError = 'leaf-click: ' + result
    await page.waitForTimeout(1000)
  }
  throw new Error(`openConversation 4 轮未成功，最后错误: ${lastError}`)
}

export async function rpc(page, action, args = {}) {
  return page.evaluate(async ({ action, args }) => {
    const r = await fetch('/xq-rpc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: location.origin },
      body: JSON.stringify({ action, args }),
    })
    return r.json()
  }, { action, args })
}

export { expect }

// ===== 公共前置与探针（两个 spec 共用）=====

export const PRESET = { x: 420, y: 160 }

// 公共前置：徽章挂载 → 会话视图 → 预设点收敛 → 刷新 → hydrate。
// 从 badge.spec.beforeEach 上提（迁剩余断言时 panels.spec 复用）
export async function badgeReady(page) {
  await page.goto('/')
  await page.waitForSelector('.xq-badge', { timeout: 45_000 })
  await openConversation(page)
  // 确定性起点：固定到中部安全区。ui.set 会与客户端 hydrate 后的防抖 saveUi 竞态
  // （旧值可能反扑）——设置后验证，被反扑则重设，最多 5 轮收敛
  let presetApplied = false
  for (let i = 0; i < 5 && !presetApplied; i++) {
    await rpc(page, 'ui.set', { badgePos: PRESET, badgeW: null })
    await page.waitForTimeout(1200) // saveUi 800ms debounce 过窗
    const cur = await rpc(page, 'ui.get')
    presetApplied = cur.data.badgePos && cur.data.badgePos.x === PRESET.x && cur.data.badgePos.y === PRESET.y
  }
  if (!presetApplied) throw new Error('badgePos 预设 5 轮未收敛')
  await page.goto('/')
  await page.waitForSelector('.xq-badge', { timeout: 45_000 })
  // 等 hydrate：会话视图异步恢复，徽章可能先以空 store 渲染（style.left 为空），
  // 此时拖拽/落盘链路都没接上——style 非空才是可交互的证据
  const badge = page.locator('.xq-badge')
  await expect
    .poll(() => badge.evaluate((el) => (el.style.left ? 'HYDRATED' : 'PENDING')))
    .toBe('HYDRATED')
  // hydrate 后布局仍在收尾（面板挂载/数据填充触发重渲染），
  // 拖拽落在重渲染窗口会被打断——留稳定窗（对照成功案例的 3s 等待）
  await page.waitForTimeout(2500)
}

// 数据可用性探针：quote RPC 失败（cookie 过期/WAF/匿名种子被拦）时，
// 数据类断言整体环境豁免（[waf] 是宿主侧正确分类，非回归）——bash 版同款分级
export async function probeData(page) {
  const res = await rpc(page, 'quote', { symbols: ['SH000001'] })
  return Boolean(res.ok && res.data)
}
