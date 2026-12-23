// 徽章全量断言（serial 共享世界态）——迁移自 scripts/browser-interact.sh 全部 17 项 pass 断言。
//
// 性能设计（2026-12-14）：串行共享一次 setup（徽章挂载+会话视图 ~40s 只做一次），
// 每条测试只做自己的最小重置；仅拖拽/钳制需要确定性起点（preset 收敛+刷新+hydrate），
// 其余直接复用当前状态。对比"每测试全前置"的 5-6 分钟，全程 ~2 分钟。
import { test, expect, rpc, openConversation, sel } from './fixture.mjs'

const PRESET = { x: 420, y: 160 }

test.describe.configure({ mode: 'serial' })

// 每条测试的轻前置：goto + 徽章挂载 + 重开会话视图（~8s；已验证 dsh 无会话自动恢复，
// 每次 goto 后都必须重开）。昂贵的 preset 收敛+刷新+hydrate 只在拖拽/钳制里做。
test.beforeEach(async ({ page }) => {
  // 测试时钟接缝：沉浸式阈值守卫（pure.js 读 window.__XQ_BADGE_DIM_MS__）缩到 1s，
  // 免去用例内 20s+ 贴边等待（生产不设置该全局，行为不变；须在 goto 前注入）
  await page.addInitScript(function () { window.__XQ_BADGE_DIM_MS__ = 1000 })
  await page.goto('/')
  await page.waitForSelector(sel.badge, { timeout: 45_000 })
  await openConversation(page)
})

// ui.set 写入 → 防抖过窗 → 验证，被客户端 saveUi 反扑则重设（5 轮收敛上限）
async function uiSetUntil(page, patch, verify) {
  for (let i = 0; i < 5; i++) {
    await rpc(page, 'ui.set', patch)
    await page.waitForTimeout(1200) // saveUi 800ms debounce 过窗
    if (verify((await rpc(page, 'ui.get')).data)) return
  }
  throw new Error(`ui.set 5 轮未收敛: ${JSON.stringify(patch)}`)
}

async function reloadAndHydrate(page) {
  await page.goto('/')
  await page.waitForSelector(sel.badge, { timeout: 45_000 })
  const badge = page.locator(sel.badge)
  await expect
    .poll(() => badge.evaluate((el) => (el.style.left ? 'HYDRATED' : 'PENDING')))
    .toBe('HYDRATED')
  // hydrate 后布局仍在收尾（重渲染窗口内拖拽会被打断）
  await page.waitForTimeout(2500)
}

// 拖拽/钳制专用：确定性起点（preset 收敛→刷新→hydrate→稳定窗）
async function freshAtPreset(page) {
  await uiSetUntil(page, { badgePos: PRESET, badgeW: null }, (d) =>
    d.badgePos && d.badgePos.x === PRESET.x && d.badgePos.y === PRESET.y)
  await reloadAndHydrate(page)
}

// 拖宽两连（resize 与 dblclick 复用）：拖 ⤡ 使 badgeW 落盘 >0，返回拖宽前宽度
async function widen(page) {
  const badge = page.locator(sel.badge)
  const baseW = (await badge.boundingBox()).width
  const grip = page.locator(sel.badgeGrip)
  const g = await grip.boundingBox()
  const gx = g.x + g.width / 2, gy = g.y + g.height / 2
  await page.mouse.move(gx, gy)
  await page.mouse.down()
  await page.mouse.move(gx + 100, gy, { steps: 5 })
  await page.mouse.up()
  await expect
    .poll(async () => (await rpc(page, 'ui.get')).data.badgeW, { timeout: 15_000 })
    .toBeGreaterThan(0)
  return baseW
}

// 打开面板：点徽章；首击可能被吞——没出现就再点一次（bash 版同款兜底）
async function openDock(page) {
  await page.locator(sel.badge).click()
  const dock = page.locator(sel.dock)
  try {
    await dock.waitFor({ state: 'visible', timeout: 5000 })
  } catch {
    await page.locator(sel.badge).click()
    await dock.waitFor({ state: 'visible', timeout: 8000 })
  }
  return dock
}

test('徽章挂载：结构 + 头部水平排列 + 16×16 手柄', async ({ page }) => {
  const badge = page.locator(sel.badge)
  await expect(badge).toBeVisible()
  await expect(page.locator(sel.badgeHd)).toHaveCSS('flex-direction', 'row')

  const grip = page.locator(sel.badgeGrip)
  await expect(grip).toBeVisible()
  const box = await grip.boundingBox()
  expect(box.width).toBeLessThanOrEqual(20)
  expect(box.height).toBeLessThanOrEqual(20)
})

test('拖拽：位置生效并持久化（移出预设点）', async ({ page }) => {
  await freshAtPreset(page)
  const badge = page.locator(sel.badge)
  const c = await badge.boundingBox()
  const cx = c.x + c.width / 2, cy = c.y + c.height / 2
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  await page.mouse.move(cx - 100, cy + 80, { steps: 5 })
  await page.mouse.up()

  await expect
    .poll(() => badge.evaluate((el) => (el.style.left ? 'MOVED' : 'NOT')))
    .toBe('MOVED')

  // 持久化（强断言）：badgePos 必须移出预设点——只查"是对象"会被 rpc 预设值骗过
  await expect
    .poll(async () => {
      const p = (await rpc(page, 'ui.get')).data.badgePos
      return p && (p.x !== PRESET.x || p.y !== PRESET.y)
    }, { timeout: 15_000 })
    .toBe(true)
})

test('⤡ 拖宽：渲染变宽并持久化 badgeW', async ({ page }) => {
  // 确定性起点（bash 版同坑）：上一测试可能把徽章拖到视口边缘，grip 目标不可靠
  await freshAtPreset(page)
  const baseW = await widen(page)
  const badge = page.locator(sel.badge)
  const newW = (await badge.boundingBox()).width
  expect(newW, '渲染宽度应明显变宽').toBeGreaterThan(baseW + 40)
  // 持久化强断言对齐 bash 版：badgeW > base+20（而非弱化的 >0）
  await expect
    .poll(async () => (await rpc(page, 'ui.get')).data.badgeW, { timeout: 15_000 })
    .toBeGreaterThan(baseW + 20)
})

test('双击手柄复位：badgeW 回落 null（回归：曾落盘为下限 120）', async ({ page }) => {
  await widen(page)
  // Playwright dblclick 两次点击间隔足够短，产生真实 dblclick DOM 事件
  // （bash 版受 agent-browser 间隔限制只能派发合成事件）
  await page.locator(sel.badgeGrip).dblclick()
  await expect
    .poll(async () => (await rpc(page, 'ui.get')).data.badgeW, { timeout: 15_000 })
    .toBeNull()
})

// 把徽章泊到右下角（dock tab 条在左上，展开态徽章会盖住 tab 导致点击被拦截——实测 flaky 源）。
// 泊定后 reload+hydrate，之后的 dock 类测试共享该位置。
async function parkBadge(page) {
  await uiSetUntil(page, { badgePos: { x: 1000, y: 600 } }, (d) =>
    d.badgePos && d.badgePos.x === 1000 && d.badgePos.y === 600)
  await reloadAndHydrate(page)
}

test('面板开关与四 tab', async ({ page }) => {
  await parkBadge(page)
  const dock = await openDock(page)
  await expect(dock).toBeVisible()

  const tabs = await page.locator(sel.tab).allTextContents()
  expect(tabs).toEqual(['行情', '热榜', '搜索', '快讯'])

  await page.locator(sel.badge).click()
  await expect(page.locator(sel.dock)).toHaveCount(0, { timeout: 8000 })
})

test('搜索 tab 有输入框', async ({ page }) => {
  await openDock(page)
  await page.locator(sel.tab, { hasText: '搜索' }).click()
  await expect(page.locator(sel.dockInput)).toBeVisible({ timeout: 8000 })
})

test('行情 tab：指数网格与自选数据（review 补迁：bash 版 3 项）', async ({ page }) => {
  const probe = await rpc(page, 'quote', { symbols: ['SH000001'] })
  test.skip(probe.ok === false, `上游不可用（${String(probe.error).slice(0, 60)}）——行情数据断言环境豁免`)
  await openDock(page)
  // bash 版同款三断言（全局选择器——指数网格/自选表渲染在徽章展开卡片内，不在 dock）：
  // 指数网格 ≥4 行、每行有数字报价、自选网格非空
  await expect
    .poll(() => page.locator(sel.idxRow).count(), { timeout: 20_000 })
    .toBeGreaterThanOrEqual(4)
  const rowsHaveNumbers = await page.evaluate((selRow) => {
    const rows = document.querySelectorAll(selRow)
    return Array.from(rows).every((r) => /[+-]?\d/.test(r.textContent))
  }, sel.idxRow)
  expect(rowsHaveNumbers, '每行指数都有数字报价').toBe(true)
  await expect
    .poll(() => page.locator(sel.wgridItem).count(), { timeout: 20_000 })
    .toBeGreaterThanOrEqual(1)
})

test('热榜 tab 渲染数据', async ({ page }) => {
  const probe = await rpc(page, 'hot', { market: 'cn', size: 10 })
  // 结构化错误（[waf]/[login_required]/[seed_blocked] 等）= 宿主正确分类，环境豁免非回归
  test.skip(probe.ok === false, `上游不可用（${String(probe.error).slice(0, 60)}）——环境豁免`)
  await openDock(page)
  await page.locator(sel.tab, { hasText: '热榜' }).click()
  await expect
    .poll(() => page.locator(sel.hotRow).count(), { timeout: 70_000, intervals: [3_000] })
    .toBeGreaterThan(0)
})

test('快讯 tab 有时间线内容', async ({ page }) => {
  const probe = await rpc(page, 'news', { count: 5 })
  test.skip(probe.ok === false, `上游不可用（${String(probe.error).slice(0, 60)}）——环境豁免`)
  await openDock(page)
  await page.locator(sel.tab, { hasText: '快讯' }).click()
  await expect
    .poll(async () => {
      const text = await page.locator(sel.dock).textContent()
      return (text.match(/小时|分钟|今天|昨天|\d{1,2}月/g) || []).length
    }, { timeout: 70_000, intervals: [3_000] })
    .toBeGreaterThan(0)
})

test('越屏恢复钳制：99999 恢复进视口并落盘修正', async ({ page }) => {
  await freshAtPreset(page)
  // 与 preset 同款竞态：写 99999 后验证宿主确实接受（被反扑则重设）
  let offscreenApplied = false
  for (let i = 0; i < 5 && !offscreenApplied; i++) {
    await rpc(page, 'ui.set', { badgePos: { x: 99999, y: 99999 } })
    await page.waitForTimeout(1200)
    const cur = await rpc(page, 'ui.get')
    offscreenApplied = cur.data.badgePos && cur.data.badgePos.x === 99999 && cur.data.badgePos.y === 99999
  }
  if (!offscreenApplied) throw new Error('99999 预设 5 轮未收敛')
  await page.goto('/')
  const badge = page.locator(sel.badge)
  await expect(badge).toBeVisible()

  // 等 hydrate 完成（会话视图异步恢复，徽章可能先以空 store 渲染——style.left 为空，
  // 此时钳制/落盘链路都没跑；style 非空才是 hydrate 生效的证据）
  await expect
    .poll(() => badge.evaluate((el) => (el.style.left ? 'HYDRATED' : 'PENDING')))
    .toBe('HYDRATED')

  await expect
    .poll(() => badge.evaluate((el) => {
      const r = el.getBoundingClientRect()
      const inView = r.left >= 0 && r.top >= 0
        && r.right <= window.innerWidth + 1 && r.bottom <= window.innerHeight + 1
      return inView ? 'IN_VIEW' : `OUT_${Math.round(r.left)},${Math.round(r.top)}`
    }))
    .toBe('IN_VIEW')

  await expect
    .poll(async () => {
      const p = (await rpc(page, 'ui.get')).data.badgePos
      return p && p.x !== 99999 && p.y !== 99999
    }, { timeout: 30_000 })
    .toBe(true)
})

// ---- 沉浸式淡出（2026-12-22）：指针离开满 BADGE_DIM_IDLE_MS(pure.js, 10s) 后淡出，hover 即醒 ----
test('沉浸式：空闲淡出 + 悬停恢复 + 拖拽/键盘持有不淡出', async ({ page }) => {
  const badge = page.locator(sel.badge)
  const dim = page.locator(sel.badgeDim)

  // 挂载即起算：不碰徽章 → 阈值（接缝后 1s）后进入淡出态
  await expect(badge).toBeVisible()
  await expect(dim).toBeAttached({ timeout: 8_000 })

  // hover 即醒：类被摘除
  await badge.hover()
  await expect(dim).toHaveCount(0)

  // 键盘焦点持有：鼠标已离开，聚焦后跨过整个阈值周期仍不淡出（a11y：不淡出可聚焦元素）
  await page.mouse.move(5, 5)   // 指针离开徽章
  await badge.focus()
  await page.waitForTimeout(2_500)   // 跨过阈值(接缝后 1s) + 余量
  await expect(dim).toHaveCount(0)

  // 失焦后恢复空闲计时：再过一个阈值周期进入淡出态
  await badge.blur()
  await expect(dim).toBeAttached({ timeout: 8_000 })
})

// ---- 数据时间标注（2026-12-22）：头部显示指数 quote 自带 time（本机时区 hh:mm:ss），个股 title 追加各自时刻 ----
test('数据时间：头部时刻元素 + 个股悬浮提示含各自行情时间', async ({ page }) => {
  const dt = page.locator('[data-testid=xq-datatime]')
  // live 上游 quote 自带 time；元素出现后内容必须是 hh:mm:ss 格式
  await expect(dt).toBeVisible({ timeout: 30_000 })
  await expect(dt).toHaveText(/^\d{2}:\d{2}:\d{2}$/)

  // 个股行 title 追加 ' · hh:mm:ss'（同一绝对时刻按本机时区）
  const item = page.locator('[data-testid=xq-wgrid-item]').first()
  await expect(item).toBeVisible({ timeout: 30_000 })
  const title = await item.getAttribute('title')
  expect(title).toMatch(/· \d{2}:\d{2}:\d{2}$/)
})

// ---- 三态等高骨架（2026-12-22）：财务/热议分区 load→ok|err，占位与真数据同构等高，不再跳高 ----
test('详情三态：骨架占位 → 数据落位，结算后无残留骨架', async ({ page }) => {
  const probe = await rpc(page, 'quote', { symbols: ['SH000001'] })
  test.skip(probe.ok === false, `上游不可用（${String(probe.error).slice(0, 60)}）——行情数据断言环境豁免`)
  const dock = await openDock(page)

  // 从热榜打开一只真实个股（指数无财务/热议数据，分区会合法地不渲染，无法验证骨架）
  await page.locator(sel.tab, { hasText: '热榜' }).click()
  const hotRow = page.locator(sel.hotRow).first()
  await expect(hotRow).toBeVisible({ timeout: 30_000 })
  await hotRow.click()

  // 防空转：详情必须真的渲染出来（返回按钮可见）——1.29.0 的 secState 漏出曾让面板槽位
  // 整体崩溃，而骨架断言在空 dock 上被欺骗性满足（skb 计数 0 ≡ 结算）。此断言是那次的补丁。
  await expect(dock.locator('.xq-detail-name')).toBeVisible({ timeout: 30_000 })

  // 结算判定：详情打开后，骨架 shimmer（.xq-skb）最终必须全部消失——
  // 换成真数据、空数据不渲染或"加载失败"文案，三态任意其一，唯独骨架不能残留
  await expect
    .poll(async () => {
      const sk = await dock.locator('.xq-skb').count()
      return sk === 0 ? 'SETTLED' : 'PENDING'
    }, { timeout: 45_000 })
    .toBe('SETTLED')

  // 结算后若分区卡片存在，必须有真实内容或明确的失败文案（不允许空壳）
  for (const tid of ['xq-fin-card', 'xq-kol-card']) {
    const card = dock.locator(`[data-testid=${tid}]`)
    if (await card.count()) {
      const text = await card.textContent()
      expect(text.length, tid + ' 结算后非空壳').toBeGreaterThan(0)
    }
  }
})
