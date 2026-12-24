// Playwright Test 配置 —— 架构参照 left0ver/dsh-file-review（同为 dsh web 插件）：
//   webServer 托管 dsh 生命周期（start-dsh.mjs 前台运行，Playwright 起停 + 就绪探测）
//   setup project 消费单次 token → storageState 共享登录态
//   单 worker 串行（拖拽/钳制互相依赖状态）、CI 才重试、失败留 trace + 截图
import { defineConfig } from '@playwright/test'

const port = Number(process.env.E2E_PORT ?? 3080)
const baseURL = `http://127.0.0.1:${port}`

export default defineConfig({
  testDir: '.',
  // 截图 lane（shots.config.mjs + shots/）独立运行，不进 CI 套件
  testIgnore: '**/shots/**',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 2 : 1,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    // 不下载 190M 的 headless-shell：channel 'chromium' 让 headless 复用完整 Chromium
    channel: 'chromium',
    headless: true, // 显式无头，杜绝任何 GUI 弹出
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },
  outputDir: 'test-results',
  projects: [
    { name: 'setup', testMatch: /auth\.setup\.mjs/ },
    {
      name: 'standalone',
      // storageState 只给业务项目：setup 项目本身不能依赖它尚未产出的登录态
      use: { baseURL, storageState: `${import.meta.dirname}/.auth/storage-state.json` },
      dependencies: ['setup'],
    },
  ],
  webServer: {
    command: `node "${import.meta.dirname}/start-dsh.mjs" ${port}`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
})
