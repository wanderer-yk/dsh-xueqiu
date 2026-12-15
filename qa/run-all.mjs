// qa/run-all.mjs — 离线 QA 单一入口（2026-12-15 收敛：替代 package.json 13 连 && 与
// check.yml 两份手抄脚本列表——此前已出现本地链与 CI 列表顺序 drift）。
// 用法：node qa/run-all.mjs（快速套件）/ node qa/run-all.mjs --full（加 unit/cookie/edge）
// 新增 qa 脚本只改本文件一处；脚本自身仍可单独 node qa/xxx.mjs 运行。
import { spawnSync } from 'node:child_process'

const FAST = [
  'qa/fence.mjs',           // 安全栅栏（dispatch/同源/注入面）
  'qa/regress-v1228.mjs',   // v1.22.8 回归（lastSyncAt 推进/unhandledRejection 防线）
  'qa/persist-upgrade.mjs', // 持久化升级演练（真实用户数据形态）
  'qa/state-paths.mjs',     // 状态文件路径
  'qa/vol-units.mjs',       // 成交量单位/kline 周期白名单
  'qa/client-pure.mjs',     // client 纯函数 + poll 层
  'qa/cache.mjs',           // TTL/容量/FIFO 淘汰（假时钟）
  'qa/client-bundle.mjs',   // 静态 client bundle eval 冒烟
  'qa/scheduler.mjs',       // 调度闸不变式（假时钟）
  'qa/transport.mjs',       // fetch/curl 双传输与降级窗口
  'qa/host-entry.mjs',      // 静态入口形态
]
const SLOW = [
  'qa/unit.mjs',            // 整插件行为（80 断言，假时钟接缝已压到亚秒级睡眠）
  'qa/cookie.mjs',          // 播种链/种子回退
  'qa/edge.mjs',            // 黑盒边界（假时钟接缝已压退避/预播种）
]

const mode = process.argv.includes('--full') ? 'full' : 'fast'
const list = mode === 'full' ? [...FAST, ...SLOW] : FAST
let failed = 0
const t0 = Date.now()
for (const f of list) {
  const s = Date.now()
  const r = spawnSync(process.execPath, [f], { stdio: 'inherit' })
  if (r.status !== 0) { failed++; console.error('❌ ' + f + '（' + (Date.now() - s) + 'ms，exit ' + r.status + '）') }
  else console.log('✅ ' + f + '（' + (Date.now() - s) + 'ms）')
}
const dt = ((Date.now() - t0) / 1000).toFixed(1)
console.log('\n== run-all ' + mode + '：' + (list.length - failed) + '/' + list.length + ' 通过，耗时 ' + dt + 's ==')
process.exit(failed ? 1 : 0)
