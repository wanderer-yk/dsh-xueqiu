// gen-static.py 的 host 打包子进程：走 esbuild JS API 而非 bin/esbuild。
// 原因：esbuild 的 postinstall 会把 bin/esbuild 替换为平台原生二进制
// （2026-12-15 CI 实证：`node node_modules/esbuild/bin/esbuild` 对二进制报
// "Invalid or unexpected token"），JS API 是唯一跨平台稳定入口。
// 输出：bundle 后的 ESM 文本打到 stdout；失败非零退出。
import esbuild from 'esbuild'

try {
  const r = await esbuild.build({
    entryPoints: ['src/host/plugin.js'],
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
