// 徽章核心断言（试点）—— 迁移自 scripts/browser-interact.sh 第 1/2/5 节。
// 架构：fixture.mjs 提供自动遮罩处理与 rpc helper（参照 left0ver/dsh-file-review）。
import path from 'node:path'
import { test, expect, rpc, openConversation } from './fixture.mjs'

const authFile = path.join(import.meta.dirname, '.auth')
const PRESET = { x: 420, y: 160 }

test.beforeEach(async ({ page }) => {
  // 徽章挂载（SPA 冷启动慢，事件驱动等待替代 bash 版 6×5s 轮询）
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
})

test('徽章挂载：结构 + 头部水平排列 + 16×16 手柄', async ({ page }) => {
  const badge = page.locator('.xq-badge')
  await expect(badge).toBeVisible()
  await expect(page.locator('.xq-badge-hd')).toHaveCSS('flex-direction', 'row')

  const grip = page.locator('.xq-badge-grip')
  await expect(grip).toBeVisible()
  const box = await grip.boundingBox()
  expect(box.width).toBeLessThanOrEqual(20)
  expect(box.height).toBeLessThanOrEqual(20)
})

test('拖拽：位置生效并持久化（移出预设点）', async ({ page }) => {
  const badge = page.locator('.xq-badge')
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
      const p = (await rpc(page, "ui.get")).data.badgePos
      return p && (p.x !== PRESET.x || p.y !== PRESET.y)
    }, { timeout: 15_000 })
    .toBe(true)
})

test('越屏恢复钳制：99999 恢复进视口并落盘修正', async ({ page }) => {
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
  const badge = page.locator('.xq-badge')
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
      const p = (await rpc(page, "ui.get")).data.badgePos
      return p && p.x !== 99999 && p.y !== 99999
    }, { timeout: 30_000 })
    .toBe(true)
})
