// Auth setup：消费单次 token、把 auth cookie 存为 storageState 供全部测试复用。
// dsh web 新版 token 是单次消费语义（消费即作废、种 auth cookie）——
// 每个测试都是新 context，靠 storageState 共享登录态（社区标准 auth 模式）。
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { test as setup, expect } from '@playwright/test'

const authFile = path.join(import.meta.dirname, '.auth', 'storage-state.json')

setup('authenticate', async ({ page, baseURL }) => {
  setup.setTimeout(180_000) // 冷启动 + token 打印可能 >60s
  if (existsSync(authFile)) return // reuseExistingServer 场景：token 已被消费过，cookie 仍有效

  const port = new URL(baseURL).port
  // start-dsh.mjs 把 launch url 写到 <repoRoot>/.e2e/ 下（对齐 file-review 的 readLaunchUrl）
  const urlFile = path.join(import.meta.dirname, '..', '.e2e', `dsh-web-${port}.url`)
  const deadline = Date.now() + 120_000
  let launchUrl = ''
  while (Date.now() < deadline) {
    launchUrl = existsSync(urlFile) ? readFileSync(urlFile, 'utf8').trim() : ''
    if (launchUrl) break
    await new Promise((r) => setTimeout(r, 300))
  }
  expect(launchUrl, `launch url 应已写入 ${urlFile}`).not.toBe('')

  await page.goto(launchUrl) // 唯一一次 token 消费，种 auth cookie
  page.on('console', (m) => { if (m.type() === 'error') console.log('[setup][console-err]', m.text().slice(0, 300)) })
  page.on('pageerror', (e) => console.log('[setup][page-err]', String(e).slice(0, 300)))
  await page.waitForTimeout(5000)
  console.log('[setup] url=', page.url(), 'root_len=', await page.evaluate(() => document.getElementById('root')?.innerHTML.length ?? -1).catch(() => 'eval-fail'))
  await expect(page.locator('.xq-badge')).toBeVisible({ timeout: 45_000 })
  await page.context().storageState({ path: authFile })
})
