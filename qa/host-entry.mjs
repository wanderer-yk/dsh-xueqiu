// qa/host-entry.mjs — host 静态入口形态检查（P4：src/index.js 为手写再导出，非生成物）。
// 原「unit.mjs --static 全套对静态形态重跑」的替代：再导出入口与真源是同一模块对象，
// 无打包变换即无形态漂移，仅需断言入口可达且插件面完整（v1.7.0 事故类的结构防线收敛于此）。
import { loadStaticPluginLoader } from './mock-ctx.js'

const results = []
function ok(cond, name, detail) {
  results.push(cond)
  console.log((cond ? '✅' : '❌') + ' ' + name + (cond ? '' : '  >> ' + String(detail).slice(0, 240)))
}

const loader = await loadStaticPluginLoader()
const plugin = loader()
ok(plugin && typeof plugin === 'object', 'src/index.js 再导出可达', typeof plugin)
ok(Array.isArray(plugin.inject) && plugin.inject.includes('std:timer'), '入口 inject 声明完整（DSH 0.4.0 std:timer 键）', JSON.stringify(plugin.inject))
ok(typeof plugin.apply === 'function', '入口 apply 可调用')

const failed = results.filter((r) => !r).length
console.log('========== host-entry 汇总 ==========')
console.log(`总计: ${results.length}，通过: ${results.length - failed}，失败: ${failed}`)
process.exit(failed ? 1 : 0)
