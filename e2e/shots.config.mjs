// 截图 lane —— 独立 Playwright 配置，复用主 E2E 的引导/登录态基建，
// 只跑 e2e/shots/ 下的用例；不进 CI 套件（主配置 testDir='.' 时会被
// testIgnore 排除——见 playwright.config.mjs 未排除前不要让本目录出现 *.spec.mjs）。
// 用途：assets/ 三张官方截图的再生成（README/目录站配图与当前 UI 一致性）。
// 运行：E2E_PORT=3080 pnpm exec playwright test -c e2e/shots.config.mjs
import { defineConfig } from '@playwright/test'

const port = Number(process.env.E2E_PORT ?? 3080)
const baseURL = `http://127.0.0.1:${port}`

export default defineConfig({
  testDir: import.meta.dirname,
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL,
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 2,
    colorScheme: 'light',
    channel: 'chromium',
    headless: true,
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },
  outputDir: 'test-results-shots',
  projects: [
    { name: 'setup', testMatch: /auth\.setup\.mjs/ },
    {
      name: 'shots',
      testMatch: /gen\.spec\.mjs/,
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
