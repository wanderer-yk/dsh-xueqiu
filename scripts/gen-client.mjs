// gen-static.py 的 client 打包子进程：走 esbuild JS API（同 gen-host.mjs，bin/esbuild
// postinstall 后是原生二进制不可直接 node 调用）。
// 输出：bundle 后的 ESM 文本（入口 export default 保留，由 gen-static.py 做确定性形态变换）
// 打到 stdout；失败非零退出。
// 与 host 的差异：client 代码使用裸 `React` 标识符（动态形态由加载器闭包注入、
// 静态形态由 __ModuleLoader__ factory 的 require 注入）——bundle 内不解析、保持自由变量。
import esbuild from 'esbuild'

try {
  const r = await esbuild.build({
    entryPoints: ['src/client/plugin.js'],
    bundle: true,
    format: 'esm',
    charset: 'utf8',
    logLevel: 'error',
    write: false,
  })
  process.stdout.write(r.outputFiles[0].text)
} catch (e) {
  console.error(String(e && e.message ? e.message : e))
  process.exit(1)
}
