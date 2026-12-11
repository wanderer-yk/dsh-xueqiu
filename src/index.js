// src/index.js — host 静态入口（手写，非生成物）。
// P4（2026-12-11）：宿主加载的是普通 ESM，直接再导出真源入口即可——不再生成单文件
// host 产物，"动态/静态 host 双形态漂移"（v1.7.0 事故类）从结构上消失。
// client 侧因 __ModuleLoader__ CJS 工厂 + vendored KLineChart 仍由 scripts/gen-static.py 生成。
export { default } from './host/plugin.js'
