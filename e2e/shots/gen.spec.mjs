// 官方截图再生成：assets/panel.png（主面板）/ detail.png（个股详情）/ badge.png（行情区域）。
// 复用主 E2E 基建：真实 dsh web + 种子会话 + live 行情（需未被风控拦截的网络）。
// 产物先落 e2e/shots/out/，人工核验后再拷贝进 assets/（不直接覆盖官方图）。
import path from 'node:path'
import fs from 'node:fs'
import { test, expect, sel, openConversation, rpc } from '../fixture.mjs'

const OUT = path.join(import.meta.dirname, 'out')
fs.mkdirSync(OUT, { recursive: true })

// 徽章（行情区域）拖宽到 480，让主面板表格有呼吸感（默认 320 太窄，⤡ 上限即 480）
async function widenRegion(page) {
  for (let i = 0; i < 5; i++) {
    await rpc(page, 'ui.set', { badgeW: 480 })
    await page.waitForTimeout(600)
    const w = (await rpc(page, 'ui.get')).data.badgeW
    if (w === 480) return
  }
  throw new Error('badgeW=480 未落盘（防抖竞态 5 轮未收敛）')
}

async function dockReady(page) {
  try {
    // 面板打开 + 行情 tab 数据就位：4 张指数卡 + 自选行有真实涨跌幅（非 '--' 占位）
    await expect(page.locator(sel.dock)).toBeVisible()
    await page.locator(sel.tab, { hasText: '行情' }).click() // tab 有记忆，不保证默认在行情
    await expect(page.locator('.xq-idx-card')).toHaveCount(4)
    await expect
      .poll(
        () =>
          page.locator('.xq-grid-row').first().innerText().catch(() => ''),
        { timeout: 30_000 }
      )
      .toContain('%')
    // 指数卡也等真实值（跳过骨架）
    await expect.poll(async () => {
      const t = await page.locator('.xq-idx-card').first().innerText().catch(() => '')
      return /\d/.test(t.replace(/\D/g, '')) && t.includes('%') ? 'ok' : t
    }).toBe('ok')
  } catch (e) {
    await page.locator(sel.dock).screenshot({ path: path.join(OUT, 'debug-dock.png') }).catch(() => {})
    throw e
  }
}

test('capture assets screenshots', async ({ page }) => {
  await page.goto('/') // dsh 无会话自动恢复：每次加载后都要重新挂徽章+重开会话
  try {
    await openConversation(page)
  } catch (e) {
    await page.screenshot({ path: path.join(OUT, 'debug-open.png'), fullPage: true })
    throw e
  }
  await page.waitForSelector(sel.badge, { timeout: 45_000 })
  await widenRegion(page)
  // 徽标挪到左上角：避免悬浮卡片挡住主面板/详情的右下内容（徽标本身形态不变）
  // 展开面板：badge 点击 = 开合，状态有持久化记忆——按实际状态重试直到 dock 真的可见
  for (let i = 0; i < 4; i++) {
    if (await page.locator(sel.dock).isVisible().catch(() => false)) break
    await page.locator(sel.badge).click()
    await page.waitForTimeout(800)
  }
  if (!(await page.locator(sel.dock).isVisible())) throw new Error('badge 点击 4 轮未展开面板')

  // 徽标悬浮在面板上方会遮住表头/指数卡，还会拦截 tab 点击——截图期间临时隐藏（仅改本页 DOM，不碰产品）
  await page.evaluate(() => {
    const b = document.querySelector('[data-testid=xq-badge]')
    if (b) b.style.visibility = 'hidden'
  })
  await dockReady(page)
  // 删掉 '--' 占位行（种子自选里带了无效代码，出图不好看；点该行的 × 移除）
  for (let i = 0; i < 10; i++) {
    const badRow = page.locator('.xq-grid-row', { hasText: '--' }).first()
    if (!(await badRow.isVisible().catch(() => false))) break
    await badRow.locator('button[title=移除自选]').click()
    await page.waitForTimeout(400)
  }
  await expect(page.locator('.xq-grid-row', { hasText: '--' })).toHaveCount(0)
  await page.waitForTimeout(800) // 闪烁高亮/过渡收尾
  await page.locator(sel.dock).screenshot({ path: path.join(OUT, 'panel.png') })

  // 个股详情：点第一只自选行 → 详情名出现 → K线 canvas + 财务卡结算
  await page.locator('.xq-grid-row .xq-btn-mini', { hasText: '详情' }).first().click()
  await expect(page.locator('.xq-detail-name')).toBeVisible({ timeout: 30_000 })
  // 渐进渲染：等财务卡脱离 load 态（出现内容或明确 err），再留 K线一点绘制时间
  await expect
    .poll(
      () =>
        page
          .locator('[data-testid=xq-fin-card]')
          .innerText()
          .catch(() => ''),
      { timeout: 45_000 }
    )
    .not.toMatch(/^\s*$/)
  await page.waitForTimeout(1500)
  // 详情图要有足够高度露出完整 K线——直接改本页 DOM 高度（确定性，不赌拖拽手势；不碰产品）
  await page.evaluate(() => {
    const body = document.querySelector('.xq-dock-body')
    if (body) body.style.height = '1150px'
  })
  await page.waitForTimeout(800) // K线按新高度重绘
  await page.locator(sel.dock).screenshot({ path: path.join(OUT, 'detail.png') })

  // 行情区域（收起形态）：Esc 关详情 → 再 Esc 收起面板 → 恢复徽标可见 → 截带投影的成品图
  await page.keyboard.press('Escape')
  await page.waitForTimeout(400)
  await page.keyboard.press('Escape')
  await page.evaluate(() => {
    const b = document.querySelector('[data-testid=xq-badge]')
    if (b) b.style.visibility = ''
  })
  await expect(page.locator(sel.badge)).toBeVisible()
  await expect(page.locator(sel.dock)).not.toBeVisible()
  await page.waitForTimeout(600)
  // 带边距截一张带投影的成品图（复刻旧 badge.png 的观感）
  const box = await page.locator(sel.badge).boundingBox()
  const pad = 24
  await page.screenshot({
    path: path.join(OUT, 'badge.png'),
    clip: {
      x: Math.max(0, box.x - pad),
      y: Math.max(0, box.y - pad),
      width: box.width + pad * 2,
      height: box.height + pad * 2,
    },
  })
})
